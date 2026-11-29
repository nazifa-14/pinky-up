import { extractProductFromPage } from '../core/extractionCoordinator'
import type { Product } from '../core/types'

export function extractProduct(doc: Document = document): Product {
  return extractProductFromPage(doc)
}
