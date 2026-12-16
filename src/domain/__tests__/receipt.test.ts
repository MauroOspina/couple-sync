import {
  assignReceipt,
  matchReceiptLine,
  parsePastedReceipt,
  parseReceiptRows,
  receiptKey,
  receiptLabel,
  rowsFromOcr,
  suggestReceiptMatches,
  similarity,
  searchProducts,
  type OcrLine,
} from '@/domain/receipt';

const line = (text: string, left: number, top: number, height = 20, width = 200): OcrLine => ({
  text,
  frame: { left, top, right: left + width, bottom: top + height },
});

describe('receipt', () => {
  it('junta descripción y precio que vienen en bloques distintos pero a la misma altura', () => {
    const rows = rowsFromOcr([
      line('ATUN VAN CAMPS 3X80G', 10, 100),
      line('HUEVO AA ROJO X30', 10, 130),
      line('15.900', 400, 132, 20, 80),
      line('4.950', 400, 98, 20, 80),
    ]);
    expect(rows).toEqual(['ATUN VAN CAMPS 3X80G  4.950', 'HUEVO AA ROJO X30  15.900']);
  });

  it('lee una factura tipo D1 / Éxito', () => {
    const receipt = parseReceiptRows([
      'D1 SAS NIT 900.276.962-1',
      'FACTURA ELECTRONICA DE VENTA',
      '7702001022411 ATUN VAN CAMPS 3X80G 4.950 A',
      '7702535016383 HUEVO AA ROJO X30',
      '15.900',
      '2 UN X 3.450 LECHE ENTERA COLANTA 6.900',
      'DESCUENTO -900',
      '0,725 KG X 8.900 TOMATE CHONTO 6.452',
      'SUBTOTAL 34.202',
      'IVA 19% 790',
      'TOTAL 34.202',
      'EFECTIVO 50.000',
      'CAMBIO 15.798',
    ]);
    expect(receipt.total).toBe(34202);
    expect(receipt.lines.map(item => [item.description, item.price, item.units, item.presentation])).toEqual([
      ['Atun van camps 3x80g', 4950, 1, ''],
      ['Huevo aa rojo x30', 15900, 1, ''],
      ['Leche entera colanta', 6000, 2, ''],
      ['Tomate chonto', 6452, 1, '725 g'],
    ]);
    expect(receipt.lines[0].raw).toBe('7702001022411 ATUN VAN CAMPS 3X80G');
  });

  it('lee lo que se pega desde Gemini', () => {
    const receipt = parsePastedReceipt(
      ['Producto | Presentación | Precio', '--- | --- | ---', 'Atún en aceite | 3 und | 12500', '- Huevos AA | 30 und | $15.900', 'Pesto | | 9800', 'TOTAL | | 38.200'].join('\n'),
    );
    expect(receipt.total).toBe(38200);
    expect(receipt.lines.map(item => [item.description, item.presentation, item.price])).toEqual([
      ['Atún en aceite', '3 und', 12500],
      ['Huevos AA', '30 und', 15900],
      ['Pesto', '', 9800],
    ]);
  });

  it('si lo pegado no trae barras, lo lee como factura', () => {
    expect(parsePastedReceipt('ARROZ DIANA 500G 2.900\nTOTAL 2.900').lines[0].price).toBe(2900);
  });

  it('empareja con productos del hogar, también con palabras cortadas', () => {
    const products = ['Atunes personal', 'Atún', 'Huevos', 'Leche entera', 'Mantequilla Colanta con sal', 'Tomate'];
    expect(matchReceiptLine('HUEVO AA ROJO X30', products, new Map())).toBe('Huevos');
    expect(matchReceiptLine('MANTEQ COLANTA C/SAL 250G', products, new Map())).toBe('Mantequilla Colanta con sal');
    expect(matchReceiptLine('LECHE ENTERA COLANTA 1100ML', products, new Map())).toBe('Leche entera');
    expect(matchReceiptLine('TOMATE CHONTO', products, new Map())).toBe('Tomate');
    expect(matchReceiptLine('DETERGENTE ARIEL 3L', products, new Map())).toBeNull();
  });

  it('lo aprendido gana sobre el parecido', () => {
    const learned = new Map([[receiptKey('ATUN VAN CAMPS 3X80G'), 'Atunes personal']]);
    expect(matchReceiptLine('ATUN VAN CAMPS 3X80G', ['Atún', 'Atunes personal'], learned)).toBe('Atunes personal');
    expect(similarity('', 'Atún')).toBe(0);
  });
});

describe('detectStore', () => {
  it('reconoce la cadena en el encabezado', () => {
    expect(parseReceiptRows(['ALMACENES EXITO S.A.', 'NIT 890.900.608-9', 'ARROZ 500G 2.900']).store).toBe('Éxito');
    expect(parseReceiptRows(['D1 SAS', 'LECHE 1L 4.200']).store).toBe('D1');
    expect(parseReceiptRows(['TIENDA DON PEPE', 'PAN 1.000']).store).toBeNull();
  });
});

describe('assignReceipt', () => {
  it('llena los productos de la compra y agrega lo demás', () => {
    const receipt = parseReceiptRows(['HUEVO AA X30 15.900', 'ATUN VAN CAMPS 4.950', 'DETERGENTE ARIEL 3L 32.000', 'HUEVO AA X30 15.900']);
    const match = (raw: string) => matchReceiptLine(raw, ['Huevos', 'Atún', 'Leche entera'], new Map());
    const result = assignReceipt(
      [
        { name: 'Leche entera', hasPrice: false },
        { name: 'Huevos', hasPrice: false },
      ],
      receipt.lines,
      match,
    );
    expect(result.map(entry => [entry.item, entry.target])).toEqual([
      ['Huevos', 1],
      ['Atún', null],
      [null, null],
      ['Huevos', null],
    ]);
  });
});

describe('factura del D1 (foto real)', () => {
  // Filas como las arma rowsFromOcr a partir de la foto de una tirilla del D1 (9 dic 2026).
  const rows = [
    'D1 SAS NIT900276962-1 Gran contribuyente y Agente',
    'retenedor de IVA Res.000200/24 TEL: 018000120201',
    'CR 20 48 04 MANIZALES',
    'CLIENTE: Consumidor Final C.C: 2222222222',
    'Generacion: 2026/12/09 20:11:01',
    '#I CAN UM VALOR U CODIGO DESCRIPCION VALOR ID',
    '1 1 UN 15,950 7700304598816 HELADO DE YOG 15,950 A',
    '2 1 UN 8,700 7700304263547 JAMON SERRANO 8,700 A',
    '3 1 UN 9,700 7700304742639 JAMON DE CERD 9,700 A',
    '4 2 UN 1,250 7700304628155 AGUA CON GAS 2,500 A',
    '5 1 UN 7,900 7707110100370 CHAMPINON 250 7,900 6',
    '6 1 UN 10,500 7700304199686 QUESILLO TAJA 10,500 5',
    '13 1 UN 2,490 7700304789146 MERMELADA DE 2,490 A',
    '15 1 UN 3,850 7700304890767 PAN TAJADO MA 3,850 6',
    '21 1 UN 4,750 7700304961955 PROTECTORES F 4,750 5',
    'TOTAL - FORMA DE PAGO: CONTADO 108,510',
    'VALOR PAGADO TARJ CRE/DEB $ 108,510',
    'TARJ:1976 Recibo:021619 RRN:037580',
    'Apro:046469',
    'CAMBIO 0',
    '6 = EXCLUIDO 15,440 15,440 0',
    'C = 5 5,450 5,190 260',
    'A = 69,720 58,587 11,133',
  ];
  const receipt = parseReceiptRows(rows);

  it('lee solo los productos, con precio, unidades y sin código', () => {
    expect(receipt.store).toBe('D1');
    expect(receipt.total).toBe(108510);
    expect(receipt.lines.map(item => [item.description, item.price, item.units])).toEqual([
      ['Helado de yog', 15950, 1],
      ['Jamon serrano', 8700, 1],
      ['Jamon de cerd', 9700, 1],
      ['Agua con gas', 2500, 2],
      ['Champinon', 7900, 1],
      ['Quesillo taja', 10500, 1],
      ['Mermelada de', 2490, 1],
      ['Pan tajado ma', 3850, 1],
      ['Protectores', 4750, 1],
    ]);
    expect(receipt.lines[0].raw).toBe('7700304598816 HELADO DE YOG');
    expect(receiptLabel(receipt.lines[0].raw)).toBe('HELADO DE YOG');
  });

  it('los empareja con la despensa y sugiere parecidos', () => {
    const pantry = ['Helado de yogurt', 'Jamón Serrano', 'Jamón', 'Champiñones tajados', 'Mermelada', 'Pan tajado mantequilla', 'Pan tajado Bimbo', 'Protectores', 'Queso campesino', 'Soda'];
    const names = receipt.lines.map(item => matchReceiptLine(item.raw, pantry, new Map()));
    expect(names).toEqual([
      'Helado de yogurt',
      'Jamón Serrano',
      'Jamón',
      null,
      'Champiñones tajados',
      null,
      'Mermelada',
      'Pan tajado mantequilla',
      'Protectores',
    ]);
    expect(suggestReceiptMatches('7700304199686 QUESILLO TAJA', pantry)).toEqual([]);
    expect(suggestReceiptMatches('GALLETA TOSH', ['Galletas chip', 'Galletas mantequilla', 'Leche'])).toEqual(['Galletas chip', 'Galletas mantequilla']);
  });

  it('aprende por código de barras', () => {
    expect(receiptKey('7700304628155 AGUA CON GAS')).toBe('ean:7700304628155');
    const learned = new Map([['ean:7700304628155', 'Soda']]);
    expect(matchReceiptLine('7700304628155 AGUA C/GAS', ['Helado de yogurt'], learned)).toBe('Soda');
  });
});

describe('foto inclinada (columnas separadas)', () => {
  // La lectura devuelve cada columna como una línea aparte. La tirilla sube hacia la derecha
  // (-6°): la columna VALOR de una fila queda a la altura de la descripción de la de abajo.
  const slope = Math.tan((-6 * Math.PI) / 180);
  const columns = [10, 60, 110, 200, 420, 700];
  const table = [
    ['10', '1 UN', '1,590', '7700304395293', 'LENTEJA EL ES', '1,590 6'],
    ['11', '1 UN', '2,750', '0706460241679', 'ALIMENTO HUME', '2,750 C'],
    ['12', '1 UN', '2,700', '0706460000689', 'ALIMENTO HUME', '2,700 C'],
    ['13', '1 UN', '2,490', '7700304789146', 'MERMELADA DE', '2,490 A'],
    ['14', '1 UN', '7,990', '7702025152001', 'GALLETA TOSH', '7,990 A'],
  ];
  const ocr = table.flatMap((cells, row) =>
    cells.map((text, column) => {
      const left = columns[column];
      const width = text.length * 9;
      const top = 100 + row * 30 + (left + width / 2) * slope;
      return { text, frame: { left, top, right: left + width, bottom: top + 22 } };
    }),
  );

  it('endereza, arma bien las filas y cada producto queda con su precio', () => {
    const rows = rowsFromOcr(ocr);
    expect(rows).toHaveLength(5);
    expect(rows[3]).toBe('13  1 UN  2,490  7700304789146  MERMELADA DE  2,490 A');
    const receipt = parseReceiptRows(rows);
    expect(receipt.lines.map(item => [item.description, item.price])).toEqual([
      ['Lenteja el es', 1590],
      ['Alimento hume', 2750],
      ['Alimento hume', 2700],
      ['Mermelada de', 2490],
      ['Galleta tosh', 7990],
    ]);
  });

  it('aunque dos filas queden juntas, el precio sale de cantidad × valor unitario', () => {
    const merged = parseReceiptRows(['13 1 UN 2,490 7700304789146 MERMELADA DE 2,490 A 7,990 A']);
    expect(merged.lines.map(item => [item.description, item.price])).toEqual([['Mermelada de', 2490]]);
    const two = parseReceiptRows(['11 1 UN 2,750 0706460241679 ALIMENTO HUME 12 1 UN 2,700 0706460000689 ALIMENTO HUME 2,700 C']);
    expect(two.lines.map(item => item.price)).toEqual([2750, 2700]);
  });
});

describe('encabezado pegado al primer producto', () => {
  it('quita las columnas del encabezado, arregla "15, 950" y saca el precio del valor unitario', () => {
    const receipt = parseReceiptRows([
      'D1 SAS NIT900276962-1',
      '#I CAN UM VALOR U CODIGO 15, 950 7700304598816 HELADO DE YOG 8,700 A',
      '2 1 UN 8,700 7700304263547 JAMON SERRANO 8,700 A',
      'TOTAL 24,650',
    ]);
    expect(receipt.lines.map(item => [item.description, item.price, item.units])).toEqual([
      ['Helado de yog', 15950, 1],
      ['Jamon serrano', 8700, 1],
    ]);
    expect(receiptLabel(receipt.lines[0].raw)).toBe('HELADO DE YOG');
  });

  it('también si las columnas quedaron intercaladas', () => {
    const receipt = parseReceiptRows(['#I 1 CAN 1 UN UM VALOR U 15,950 CODIGO 7700304598816 DESCRIPCION HELADO DE YOG VALOR 15,950 ID A']);
    expect(receipt.lines.map(item => [item.description, item.price])).toEqual([['Helado de yog', 15950]]);
  });

  it('el encabezado solo no es un producto', () => {
    const receipt = parseReceiptRows(['#I CAN UM VALOR U CODIGO DESCRIPCION VALOR ID', '1 1 UN 15,950 7700304598816 HELADO DE YOG 15,950 A']);
    expect(receipt.lines).toHaveLength(1);
  });
});

describe('buscar productos por nombre', () => {
  const pantry = ['Jamón Serrano', 'Jamón', 'Queso campesino', 'Quesillo', 'Pan tajado mantequilla', 'Helado de yogurt'];
  it('cada palabra escrita es el comienzo de una palabra del nombre, sin tildes', () => {
    expect(searchProducts('jam ser', pantry)).toEqual(['Jamón Serrano']);
    expect(searchProducts('JAMON', pantry)).toEqual(['Jamón Serrano', 'Jamón']);
    expect(searchProducts('mante', pantry)).toEqual(['Pan tajado mantequilla']);
    expect(searchProducts('', pantry)).toEqual([]);
  });
  it('primero los que empiezan por lo escrito', () => {
    expect(searchProducts('que', ['Pan de queso', 'Queso campesino', 'Quesillo'])).toEqual(['Queso campesino', 'Quesillo', 'Pan de queso']);
  });
});

describe('código de barras que parece precio', () => {
  it('un código partido no se toma como valor unitario', () => {
    const receipt = parseReceiptRows(['14 1 UN 7702025 152001 GALLETA TOSH 7,990 A']);
    expect(receipt.lines.map(item => [item.description, item.price])).toEqual([['Galleta tosh', 7990]]);
    expect(receiptKey(receipt.lines[0].raw)).toBe('ean:7702025152001');
  });
  it('sin valor unitario, usa el valor de la fila', () => {
    const receipt = parseReceiptRows(['14 1 UN 7702025152001 GALLETA TOSH 7,990 A']);
    expect(receipt.lines.map(item => [item.description, item.price])).toEqual([['Galleta tosh', 7990]]);
  });
  it('un pedazo de código al final de la fila no es precio', () => {
    const receipt = parseReceiptRows(['GALLETA TOSH 7702025']);
    expect(receipt.lines).toEqual([]);
  });
});
