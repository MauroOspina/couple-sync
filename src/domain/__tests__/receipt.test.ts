import {
  assignReceipt,
  matchReceiptLine,
  parsePastedReceipt,
  parseReceiptRows,
  receiptKey,
  rowsFromOcr,
  similarity,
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
    const learned = new Map([[receiptKey('7702001022411 ATUN VAN CAMPS 3X80G'), 'Atunes personal']]);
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
