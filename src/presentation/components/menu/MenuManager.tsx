"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ListPlus, Pencil, Star, Trash2 } from "lucide-react";

import { createContext, useContext } from "react";
import { applyMenuBulkPatch, onMenuBulkPatch } from "./menu-bulk-sync";
import type { MenuCategory, MenuItem, MenuOptionGroup } from "@/src/domain/entities";
import { MenuOptionsEditor } from "@/src/presentation/components/menu/MenuOptionsEditor";
import {
  createCategoryAction,
  renameCategoryAction,
  toggleCategoryAction,
  deleteCategoryAction,
  createItemAction,
  updateItemAction,
  toggleItemAvailableAction,
  toggleItemRecommendedAction,
  deleteItemAction,
  removeItemImageAction,
  type FormState,
} from "@/src/presentation/actions/menu-actions";
import { satangToBaht } from "@/src/presentation/lib/money";
import { menuImageSrc } from "@/src/presentation/lib/menu-image";
import { isoToBangkokLocal } from "@/src/presentation/lib/bangkok-time";
import { formatDate } from "@/src/presentation/lib/format-date";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { Button } from "@/src/presentation/components/ui/Button";
import { Input } from "@/src/presentation/components/ui/Input";
import { Textarea } from "@/src/presentation/components/ui/Textarea";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { ImageCropField } from "@/src/presentation/components/ui/ImageCropField";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";
import { Modal } from "@/src/presentation/components/ui/Modal";
import { useConfirm } from "@/src/presentation/components/ui/ConfirmDialog";
import { useToast } from "@/src/presentation/components/ui/Toast";

/** Menu-options context: null when the feature is not effective for the shop. */
const OptionsCtx = createContext<Map<string, MenuOptionGroup[]> | null>(null);

export function MenuManager({
  categories,
  items: itemsProp,
  optionGroups = null,
}: {
  categories: MenuCategory[];
  items: MenuItem[];
  /** Option groups for all items — pass only when menu options are effective. */
  optionGroups?: MenuOptionGroup[] | null;
}) {
  const t = useTranslations("menu");
  // Local copy so bulk-edit results (MenuBulkList) show here without a full refresh;
  // re-synced whenever the server sends fresh props (e.g. after single-item actions).
  const [items, setItems] = useState(itemsProp);
  const [prevItemsProp, setPrevItemsProp] = useState(itemsProp);
  if (prevItemsProp !== itemsProp) {
    setPrevItemsProp(itemsProp);
    setItems(itemsProp);
  }
  useEffect(() => onMenuBulkPatch((p) => setItems((cur) => applyMenuBulkPatch(cur, p))), []);
  const optionsByItem = optionGroups
    ? optionGroups.reduce((m, g) => {
        m.set(g.menuItemId, [...(m.get(g.menuItemId) ?? []), g]);
        return m;
      }, new Map<string, MenuOptionGroup[]>())
    : null;
  const itemsByCategory = new Map<string, MenuItem[]>();
  for (const item of items) {
    const list = itemsByCategory.get(item.categoryId) ?? [];
    list.push(item);
    itemsByCategory.set(item.categoryId, list);
  }

  return (
    <OptionsCtx.Provider value={optionsByItem}>
    <div className="flex flex-col gap-4">
      <AddCategoryForm />

      {categories.length === 0 ? (
        <EmptyState
          title={t("noCategoriesTitle")}
          description={t("noCategoriesDesc")}
        />
      ) : (
        categories.map((category) => (
          <CategoryCard
            key={category.id}
            category={category}
            items={itemsByCategory.get(category.id) ?? []}
          />
        ))
      )}

      {categories.length > 0 && (
        <AddItemForm categories={categories} />
      )}
    </div>
    </OptionsCtx.Provider>
  );
}

function AddCategoryForm() {
  const t = useTranslations("menu");
  const [state, action, pending] = useActionState<FormState, FormData>(
    createCategoryAction,
    {},
  );
  return (
    <Card>
      <CardHeader title={t("addCategoryTitle")} />
      <form action={action} className="flex flex-col gap-3 sm:flex-row">
        <Input
          name="name"
          placeholder={t("addCategoryPlaceholder")}
          maxLength={60}
          required
          className="flex-1"
        />
        <Button type="submit" disabled={pending}>
          {pending ? t("addingCategory") : t("addCategoryButton")}
        </Button>
      </form>
      {state.error && <p className="mt-2 text-sm text-error">{state.error}</p>}
    </Card>
  );
}

function CategoryCard({
  category,
  items,
}: {
  category: MenuCategory;
  items: MenuItem[];
}) {
  const t = useTranslations("menu");
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, start] = useTransition();
  const [renaming, setRenaming] = useState(false);

  function toggle() {
    start(async () => {
      const res = await toggleCategoryAction(category.id, !category.isActive);
      if (res.error) toast.error(res.error);
      else router.refresh();
    });
  }

  function remove() {
    start(async () => {
      const ok = await confirm({
        title: t("deleteCategoryConfirmTitle"),
        message: t("deleteCategoryConfirmMessage"),
        confirmLabel: t("deleteCategoryConfirmLabel"),
        tone: "danger",
      });
      if (!ok) return;
      const res = await deleteCategoryAction(category.id);
      if (res.error) toast.error(res.error);
      else router.refresh();
    });
  }

  return (
    <Card className={category.isActive ? undefined : "opacity-60"}>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            {category.name}
            {!category.isActive && (
              <Badge tone="neutral">{t("categoryInactiveBadge")}</Badge>
            )}
          </span>
        }
        action={
          <span className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setRenaming(true)}
              disabled={pending}
            >
              <Pencil className="size-4" />
              {t("renameCategory")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={toggle}
              disabled={pending}
            >
              {category.isActive ? t("deactivate") : t("activate")}
            </Button>
            <button
              type="button"
              onClick={remove}
              disabled={pending}
              aria-label={t("deleteCategory")}
              title={t("deleteCategory")}
              className="inline-flex size-8 items-center justify-center rounded-lg text-muted transition hover:bg-muted-surface hover:text-error disabled:opacity-50"
            >
              <Trash2 className="size-4" />
            </button>
          </span>
        }
      />

      {items.length === 0 ? (
        <p className="text-sm text-muted">{t("noItemsInCategory")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {items.map((item) => (
            <ItemRow key={item.id} item={item} />
          ))}
        </ul>
      )}

      <RenameCategoryModal
        open={renaming}
        onClose={() => setRenaming(false)}
        category={category}
      />
    </Card>
  );
}

function RenameCategoryModal({
  open,
  onClose,
  category,
}: {
  open: boolean;
  onClose: () => void;
  category: MenuCategory;
}) {
  const t = useTranslations("menu");
  const [state, action, pending] = useActionState<FormState, FormData>(
    renameCategoryAction,
    {},
  );
  useEffect(() => {
    if (state.success) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.success]);

  return (
    <Modal open={open} onClose={onClose} title={t("renameCategoryTitle")}>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="categoryId" value={category.id} />
        <FormField label={t("categoryNameLabel")} htmlFor="renameName">
          <Input
            id="renameName"
            name="name"
            defaultValue={category.name}
            maxLength={60}
            required
          />
        </FormField>
        {state.error && <p className="text-sm text-error">{state.error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? t("saving") : t("save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ItemRow({ item }: { item: MenuItem }) {
  const t = useTranslations("menu");
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const optionsByItem = useContext(OptionsCtx);
  const tOpt = useTranslations("menuOptions");
  const [editingOptions, setEditingOptions] = useState(false);
  const itemGroups = optionsByItem?.get(item.id) ?? [];

  function toggleAvail() {
    start(async () => {
      const res = await toggleItemAvailableAction(item.id, !item.isAvailable);
      if (res.error) toast.error(res.error);
      else router.refresh();
    });
  }

  function toggleRecommend() {
    start(async () => {
      const res = await toggleItemRecommendedAction(
        item.id,
        !item.isRecommended,
      );
      if (res.error) toast.error(res.error);
      else router.refresh();
    });
  }

  function remove() {
    start(async () => {
      const ok = await confirm({
        title: t("deleteItemConfirmTitle"),
        message: t("deleteItemConfirmMessage"),
        confirmLabel: t("deleteItemConfirmLabel"),
        tone: "danger",
      });
      if (!ok) return;
      const res = await deleteItemAction(item.id);
      if (res.error) toast.error(res.error);
      else router.refresh();
    });
  }

  const thumbSrc = menuImageSrc(item);
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 items-center gap-3">
        {thumbSrc && (
          // eslint-disable-next-line @next/next/no-img-element -- served from our own API route, not a remote CDN
          <img
            src={thumbSrc}
            alt={item.name}
            className="size-12 shrink-0 rounded-lg border border-border object-cover bg-muted-surface"
          />
        )}
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{item.name}</p>
          {item.description && (
            <p className="truncate text-sm text-muted">{item.description}</p>
          )}
          <p className="text-sm text-muted">
            {t("baht", { amount: satangToBaht(item.priceSatang) })}
            {typeof item.costSatang === "number" && (
              <span className="ml-2 text-xs">
                {t("costBaht", { amount: satangToBaht(item.costSatang) })}
              </span>
            )}
          </p>
          {item.bonusPointsEnabled && item.bonusPoints > 0 && (
            <p className="mt-1 flex flex-wrap items-center gap-2">
              <Badge tone="brand">{t("bonusBadge", { n: item.bonusPoints })}</Badge>
              {item.bonusEndsAt ? (
                <span className="text-xs text-muted">
                  {t("bonusEndsOn", { date: formatDate(item.bonusEndsAt) })}
                </span>
              ) : item.bonusStartsAt ? (
                <span className="text-xs text-muted">
                  {t("bonusStartsOn", { date: formatDate(item.bonusStartsAt) })}
                </span>
              ) : null}
            </p>
          )}
        </div>
      </div>
      <span className="flex shrink-0 items-center gap-1">
        {optionsByItem && (
          <button
            type="button"
            onClick={() => setEditingOptions(true)}
            data-testid="item-options-button"
            title={tOpt("button")}
            aria-label={tOpt("button")}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-xs text-muted transition hover:bg-muted-surface hover:text-foreground"
          >
            <ListPlus className="size-4" />
            {itemGroups.length > 0 && <span>{itemGroups.length}</span>}
          </button>
        )}
        <button
          type="button"
          onClick={toggleRecommend}
          disabled={pending}
          aria-label={item.isRecommended ? t("recommended") : t("notRecommended")}
          aria-pressed={item.isRecommended}
          title={item.isRecommended ? t("recommended") : t("notRecommended")}
          className={
            item.isRecommended
              ? "inline-flex size-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100 transition hover:bg-brand-100 disabled:opacity-50"
              : "inline-flex size-8 items-center justify-center rounded-lg text-muted transition hover:bg-muted-surface hover:text-foreground disabled:opacity-50"
          }
        >
          <Star
            className="size-4"
            fill={item.isRecommended ? "currentColor" : "none"}
          />
        </button>
        <Button
          variant={item.isAvailable ? "ghost" : "outline"}
          size="sm"
          onClick={toggleAvail}
          disabled={pending}
        >
          {item.isAvailable ? t("available") : t("soldOut")}
        </Button>
        <button
          type="button"
          onClick={() => setEditing(true)}
          disabled={pending}
          aria-label={t("editItem")}
          title={t("editItem")}
          className="inline-flex size-8 items-center justify-center rounded-lg text-muted transition hover:bg-muted-surface hover:text-foreground disabled:opacity-50"
        >
          <Pencil className="size-4" />
        </button>
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          aria-label={t("deleteItem")}
          title={t("deleteItem")}
          className="inline-flex size-8 items-center justify-center rounded-lg text-muted transition hover:bg-muted-surface hover:text-error disabled:opacity-50"
        >
          <Trash2 className="size-4" />
        </button>
      </span>

      {optionsByItem && editingOptions && (
        <MenuOptionsEditor
          open={editingOptions}
          onClose={() => setEditingOptions(false)}
          itemId={item.id}
          itemName={item.name}
          groups={itemGroups}
        />
      )}
      <EditItemModal
        open={editing}
        onClose={() => setEditing(false)}
        item={item}
      />
    </li>
  );
}

function EditItemModal({
  open,
  onClose,
  item,
}: {
  open: boolean;
  onClose: () => void;
  item: MenuItem;
}) {
  const t = useTranslations("menu");
  const router = useRouter();
  const toast = useToast();
  const [state, action, pending] = useActionState<FormState, FormData>(
    updateItemAction,
    {},
  );
  const [removing, startRemove] = useTransition();
  const imageSrc = menuImageSrc(item);
  useEffect(() => {
    if (state.success) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.success]);

  function removeImage() {
    startRemove(async () => {
      const res = await removeItemImageAction(item.id);
      if (res.error) toast.error(res.error);
      else router.refresh();
    });
  }

  return (
    <Modal open={open} onClose={onClose} title={t("editItemTitle")}>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="itemId" value={item.id} />
        <input type="hidden" name="categoryId" value={item.categoryId} />
        <FormField label={t("itemNameLabel")} htmlFor="editName">
          <Input
            id="editName"
            name="name"
            defaultValue={item.name}
            maxLength={80}
            required
          />
        </FormField>
        <FormField label={t("itemPriceLabel")} htmlFor="editPrice">
          <Input
            id="editPrice"
            name="priceBaht"
            type="number"
            min={0}
            step="0.01"
            defaultValue={item.priceSatang / 100}
            required
          />
        </FormField>
        <FormField label={t("itemCostLabel")} htmlFor="editCost" hint={t("itemCostHint")}>
          <Input
            id="editCost"
            name="costBaht"
            type="number"
            min={0}
            step="0.01"
            defaultValue={
              typeof item.costSatang === "number"
                ? item.costSatang / 100
                : ""
            }
          />
        </FormField>
        <FormField label={t("itemDescLabel")} htmlFor="editDesc">
          <Textarea
            id="editDesc"
            name="description"
            rows={2}
            maxLength={200}
            defaultValue={item.description ?? ""}
          />
        </FormField>
        <BonusFields idPrefix="edit" item={item} />
        <FormField label={t("itemImageLabel")} htmlFor="editImage">
          {imageSrc && (
            <div className="mb-2 flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- served from our own API route, not a remote CDN */}
              <img
                src={imageSrc}
                alt={item.name}
                className="size-16 rounded-lg border border-border object-cover bg-muted-surface"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={removeImage}
                disabled={removing}
              >
                {removing ? t("removingImage") : t("removeImage")}
              </Button>
            </div>
          )}
          <ImageCropField
            name="image"
            aspect={1}
            label={imageSrc ? t("changeImage") : t("addImage")}
          />
        </FormField>
        {state.error && <p className="text-sm text-error">{state.error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? t("saving") : t("save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Optional per-item loyalty bonus (extra points per unit, with a promo window). */
function BonusFields({
  idPrefix,
  item,
}: {
  idPrefix: string;
  item?: MenuItem;
}) {
  const t = useTranslations("menu");
  return (
    <fieldset className="space-y-2 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium text-foreground">
        {t("bonusTitle")}
      </legend>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="bonusEnabled"
          defaultChecked={item?.bonusPointsEnabled ?? false}
          className="size-4 accent-brand-500"
        />
        {t("bonusEnabledLabel")}
      </label>
      <FormField
        label={t("bonusPointsLabel")}
        htmlFor={`${idPrefix}BonusPoints`}
      >
        <Input
          id={`${idPrefix}BonusPoints`}
          name="bonusPoints"
          type="number"
          min={0}
          max={1000}
          step={1}
          defaultValue={item?.bonusPoints ?? 0}
        />
        <p className="mt-1 text-xs text-muted">{t("bonusPointsHint")}</p>
      </FormField>
      <div className="grid grid-cols-2 gap-2">
        <FormField
          label={t("bonusStartsLabel")}
          htmlFor={`${idPrefix}BonusStarts`}
        >
          <Input
            id={`${idPrefix}BonusStarts`}
            name="bonusStartsAt"
            type="datetime-local"
            defaultValue={isoToBangkokLocal(item?.bonusStartsAt ?? null)}
          />
        </FormField>
        <FormField
          label={t("bonusEndsLabel")}
          htmlFor={`${idPrefix}BonusEnds`}
        >
          <Input
            id={`${idPrefix}BonusEnds`}
            name="bonusEndsAt"
            type="datetime-local"
            defaultValue={isoToBangkokLocal(item?.bonusEndsAt ?? null)}
          />
        </FormField>
      </div>
    </fieldset>
  );
}

function AddItemForm({ categories }: { categories: MenuCategory[] }) {
  const t = useTranslations("menu");
  const [state, action, pending] = useActionState<FormState, FormData>(
    createItemAction,
    {},
  );

  return (
    <Card>
      <CardHeader title={t("addItemTitle")} />
      <form action={action} className="flex flex-col gap-3">
        <FormField label={t("itemCategoryLabel")} htmlFor="newCategoryId">
          <select
            id="newCategoryId"
            name="categoryId"
            required
            className="w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label={t("itemNameLabel")} htmlFor="newName">
          <Input
            id="newName"
            name="name"
            placeholder={t("itemNamePlaceholder")}
            maxLength={80}
            required
          />
        </FormField>
        <FormField label={t("itemPriceLabel")} htmlFor="newPrice">
          <Input
            id="newPrice"
            name="priceBaht"
            type="number"
            min={0}
            step="0.01"
            required
          />
        </FormField>
        <FormField label={t("itemCostLabel")} htmlFor="newCost" hint={t("itemCostHint")}>
          <Input
            id="newCost"
            name="costBaht"
            type="number"
            min={0}
            step="0.01"
          />
        </FormField>
        <FormField label={t("itemDescLabel")} htmlFor="newDesc">
          <Textarea
            id="newDesc"
            name="description"
            rows={2}
            maxLength={200}
            placeholder={t("itemDescPlaceholder")}
          />
        </FormField>
        <BonusFields idPrefix="new" />
        <FormField label={t("itemImageLabel")} htmlFor="newImage">
          <ImageCropField name="image" aspect={1} label={t("addImage")} />
        </FormField>
        {state.error && <p className="text-sm text-error">{state.error}</p>}
        <Button type="submit" disabled={pending}>
          {pending ? t("addingItem") : t("addItemButton")}
        </Button>
      </form>
    </Card>
  );
}
