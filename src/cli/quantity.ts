/**
 * agrees a noun with its quantity
 * @param quantity number of items
 * @param singular noun for one item
 * @param plural noun for any other quantity
 * @returns quantity and noun
 */
export function formatQuantity(
  quantity: number,
  singular: string,
  plural = singular + 's',
): string {
  return `${quantity} ${quantity === 1 ? singular : plural}`;
}
