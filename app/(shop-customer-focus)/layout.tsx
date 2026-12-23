import { GroupIntlProvider } from "@/src/i18n/GroupIntlProvider";

/** Focus-mode customer routes: same i18n group as the shop customer PWA, but no shop shell chrome. */
export default function ShopCustomerFocusLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <GroupIntlProvider group="shopCustomer">{children}</GroupIntlProvider>;
}
