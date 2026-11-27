import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { BackHandler, FlatList, Keyboard, RefreshControl, ScrollView, View } from 'react-native';

import { AddItemBar } from '@/components/inventory/add-item-bar';
import { CategoryEditSheet } from '@/components/inventory/category-form';
import { CategoryGrid } from '@/components/inventory/category-grid';
import { ProductEditSheet } from '@/components/inventory/product-edit-sheet';
import { ProductRow } from '@/components/inventory/product-row';
import {
  AppText,
  Banner,
  Button,
  Card,
  EmptyState,
  Icon,
  IconButton,
  LoadingView,
  Screen,
  ScreenHeader,
  TextField,
} from '@/components/ui';
import { DEFAULT_CATEGORY } from '@/constants/catalog';
import { radius, spacing } from '@/constants/theme';
import { categoryEmoji, searchProducts, sortByName, summarizeCategories, type Product } from '@/domain/inventory';
import { capitalize, matchKey } from '@/domain/text';
import { makeStyles, useAppTheme } from '@/hooks/use-app-theme';
import { useLastingFlag } from '@/hooks/use-lasting-flag';
import { useRefresh } from '@/hooks/use-refresh';
import { useInventory } from '@/providers/inventory-provider';
import { useSession } from '@/providers/session-provider';

/** Despensa: categorías, búsqueda y estado de cada producto (Hay / Queda poco / Falta). */
export default function PantryScreen() {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const router = useRouter();
  const { household, isGuest } = useSession();
  const { products, ready, pendingCount, toBuyCount, cycleStatus, addProduct, refresh, categoryEmojis } = useInventory();
  const [editingCategory, setEditingCategory] = useState(false);
  const { refreshing, onRefresh } = useRefresh(refresh);
  // Con conexión, cada cambio queda pendiente un instante: el aviso solo sale si de verdad no se envía.
  const showPending = useLastingFlag(pendingCount > 0, 4000);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);

  // El botón "atrás" de Android cierra la categoría en vez de salir de la app.
  useEffect(() => {
    if (!category) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setCategory(null);
      return true;
    });
    return () => subscription.remove();
  }, [category]);

  const searching = query.trim().length > 0;
  const categories = useMemo(() => summarizeCategories(products, categoryEmojis), [products, categoryEmojis]);
  const list = useMemo(() => {
    if (searching) return sortByName(searchProducts(products, query));
    if (category) return sortByName(products.filter(product => (product.category || DEFAULT_CATEGORY) === category));
    return [];
  }, [products, query, searching, category]);

  if (!ready) return <LoadingView message="Cargando la despensa..." />;

  const inCategory = category !== null && !searching;
  const refreshControl = (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />
  );
  const hasExactMatch = list.some(product => matchKey(product.name) === matchKey(query));
  // Si el producto nuevo no encaja en ninguna categoría, se abre el editor para elegirla.
  const addFromSearch = () => {
    const product = addProduct(query, undefined, 'ok');
    setQuery('');
    if (product?.category === DEFAULT_CATEGORY) {
      Keyboard.dismiss();
      setEditing(product);
    }
  };

  return (
    <Screen>
      <ScreenHeader
        title={inCategory ? `${categoryEmoji(category, categoryEmojis)} ${category}` : 'Despensa'}
        right={
          inCategory ? (
            <IconButton icon="edit" variant="plain" accessibilityLabel="Editar categoría" onPress={() => setEditingCategory(true)} />
          ) : undefined
        }
        subtitle={
          inCategory
            ? 'Toca un producto para cambiar su estado'
            : household
              ? `🏠 ${household.name}`
              : isGuest
                ? 'Modo local · solo en este teléfono'
                : undefined
        }
        onBack={inCategory ? () => setCategory(null) : undefined}>
        <TextField
          icon="search"
          value={query}
          onChangeText={setQuery}
          onClear={() => setQuery('')}
          placeholder="Buscar o agregar un producto"
          returnKeyType="search"
          autoCorrect={false}
        />
      </ScreenHeader>

      {showPending ? (
        <Banner
          icon="cloudOff"
          message={`${pendingCount} ${pendingCount === 1 ? 'cambio se enviará' : 'cambios se enviarán'} cuando haya conexión`}
        />
      ) : null}

      {searching || inCategory ? (
        <FlatList
          data={list}
          keyExtractor={product => product.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
          ItemSeparatorComponent={Separator}
          renderItem={({ item }) => (
            <ProductRow
              product={item}
              mode="pantry"
              showCategory={searching}
              onPress={() => cycleStatus(item.id)}
              onEdit={() => setEditing(item)}
            />
          )}
          ListEmptyComponent={
            searching ? null : (
              <EmptyState emoji="📭" title="Categoría vacía" message="Agrega el primer producto con la barra de abajo." />
            )
          }
          ListFooterComponent={
            searching && !hasExactMatch ? (
              <Button
                label={`Agregar "${capitalize(query.trim())}"`}
                icon="add"
                variant="secondary"
                style={styles.footerButton}
                onPress={addFromSearch}
              />
            ) : null
          }
        />
      ) : (
        <ScrollView contentContainerStyle={styles.content} refreshControl={refreshControl}>
          {toBuyCount > 0 ? (
            <Card style={styles.summary} onPress={() => router.navigate('/mercado')} accessibilityLabel={`${toBuyCount} productos por comprar. Ir al mercado`}>
              <View style={styles.summaryIcon}>
                <Icon name="cart" size={22} color={colors.accent} />
              </View>
              <View style={styles.summaryText}>
                <AppText variant="bodyStrong">
                  {toBuyCount} {toBuyCount === 1 ? 'producto' : 'productos'} por comprar
                </AppText>
                <AppText variant="caption" tone="muted">
                  Toca para ver la lista del mercado
                </AppText>
              </View>
              <Icon name="chevronRight" size={22} color={colors.textSubtle} />
            </Card>
          ) : null}
          {categories.length > 0 ? (
            <CategoryGrid categories={categories} onSelect={setCategory} />
          ) : (
            <EmptyState
              emoji="🥫"
              title="La despensa está vacía"
              message="Escribe un producto en el buscador de arriba para agregarlo."
            />
          )}
        </ScrollView>
      )}

      {inCategory ? <AddItemBar placeholder={`Agregar a ${category}...`} onSubmit={name => addProduct(name, category)} /> : null}

      <ProductEditSheet product={editing} onClose={() => setEditing(null)} />
      <CategoryEditSheet
        category={editingCategory && category ? { name: category, emoji: categoryEmoji(category, categoryEmojis) } : null}
        onClose={() => setEditingCategory(false)}
        // Si se renombró, sigue en la misma categoría; si se borró, vuelve a la cuadrícula.
        onSaved={name => setCategory(name === DEFAULT_CATEGORY && category !== DEFAULT_CATEGORY ? null : name)}
      />
    </Screen>
  );
}

function Separator() {
  return <View style={{ height: spacing.sm }} />;
}

const useStyles = makeStyles(theme => ({
  list: { padding: spacing.lg, paddingTop: spacing.xs, paddingBottom: spacing.xxl },
  content: { padding: spacing.lg, paddingTop: spacing.xs, paddingBottom: spacing.xxl, gap: spacing.md },
  footerButton: { marginTop: spacing.md },
  summary: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  summaryIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: theme.colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryText: { flex: 1 },
}));
