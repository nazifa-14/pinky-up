//main react component for side panel : what users see when they open the extension side panel


import { useState, useEffect } from 'react'
import type { Product } from '../core/types'
import { logProductPriceTrace } from '../core/priceTrace'
import {
  Heart,
  Search,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react'

export default function App() {
  const [product, setProduct] = useState<Partial<Product> | null>(null)
  const [showInfo, setShowInfo] = useState(false)

  // Retrieve product information from Chrome storage
  useEffect(() => {
    // Get previously saved product
    chrome.storage.local.get('currentProduct', (result) => {
      logProductPriceTrace('sidepanel.storage.read', result.currentProduct)
      setProduct(result.currentProduct || null)
    })

    // Listen for newly detected products
    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange }
    ) => {
      if (changes.currentProduct) {
        logProductPriceTrace('sidepanel.storage.changed', changes.currentProduct.newValue)
        setProduct(changes.currentProduct.newValue || null)
      }
    }

    chrome.storage.onChanged.addListener(handleStorageChange)

    // Remove listener when component unmounts
    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange)
    }
  }, [])

  useEffect(() => {
    logProductPriceTrace('sidepanel.render', product)
  }, [product])

  return (
    <main className="min-h-screen bg-[#fffafc] p-5 text-[#29232b]">

      {/* Header */}
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Heart className="text-pink-600" size={25} />
          <h1 className="text-2xl font-bold">PinkyUp</h1>
        </div>

        <span className="rounded-full bg-pink-100 px-3 py-1 text-xs text-pink-700">
          BETA
        </span>
      </header>

      <p className="mt-2 text-sm text-gray-500">
        Smarter shopping. Fairer prices.
      </p>

      {/* Main section */}
      <section className="mt-8 rounded-2xl border border-pink-100 bg-white p-5">
        <div className="flex items-center gap-2">
          <Search className="text-pink-600" size={20} />
          <h2 className="font-semibold">Product comparison</h2>
        </div>

        <p className="mt-3 text-sm leading-6 text-gray-600">
          Visit a product page to start comparing similar
          products and checking their unit prices.
        </p>

        {/* Detected product */}
        <div className="mt-5 rounded-xl bg-pink-50 p-4">
          {product && (
            product.title || product.brand || product.price != null ||
            product.imageUrl || product.asin || product.size
          ) ? (
            <div>
              <p className="text-sm font-semibold text-green-700">
                Product detected!
              </p>

              {product.imageUrl && (
                <img
                  src={product.imageUrl}
                  alt={product.title || 'Detected product'}
                  className="mt-3 h-24 w-24 rounded-lg object-contain"
                />
              )}

              <h3 className="mt-3 font-medium">
                {product.title || 'Product details'}
              </h3>

              <p className="mt-1 text-sm text-gray-600">
                {product.brand || 'Brand unavailable'}
              </p>

              <p className="mt-2 font-semibold">
                {product.price != null
                  ? formatPrice(product.currency, product.price)
                  : product.startingPrice != null
                    ? `From ${formatPrice(product.startingCurrency, product.startingPrice)}`
                  : 'Price unavailable'}
              </p>

              <p className="mt-1 text-xs text-gray-500">
                {product.size || 'Size unavailable'}
              </p>

              {product.conflicts?.length ? (
                <p className="mt-2 text-xs text-amber-700">
                  Some product details differ between page sources.
                </p>
              ) : null}
            </div>
          ) : (
            <div>
              <p className="text-sm font-medium">
                No product detected yet
              </p>

              <p className="mt-1 text-xs text-gray-500">
                Open a supported retailer product page to get started.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* How it works */}
      <section className="mt-6">
        <h3 className="font-semibold">How PinkyUp helps</h3>

        <div className="mt-4 space-y-4">
          <Feature
            title="Find product twins"
            description="Discover similar products marketed to different genders."
          />

          <Feature
            title="Compare unit prices"
            description="Check whether one version costs more per unit."
          />

          <Feature
            title="Check comparability"
            description="Review ingredients, size and product similarities."
          />
        </div>
      </section>

      {/* Methodology */}
      <button
        onClick={() => setShowInfo(!showInfo)}
        className="mt-7 flex w-full items-center justify-between rounded-xl border border-gray-200 bg-white p-4 text-sm"
      >
        <span className="flex items-center gap-2">
          <ShieldCheck size={18} className="text-pink-600" />
          How PinkyUp works
        </span>

        <ArrowRight size={16} />
      </button>

      {showInfo && (
        <p className="mt-2 rounded-xl bg-pink-50 p-4 text-xs leading-5 text-gray-600">
          PinkyUp uses product similarity, size, ingredients
          and unit prices to identify potential price differences.
          A price difference alone does not prove discrimination.
        </p>
      )}

      <footer className="mt-8 text-center text-xs text-gray-400">
        PinkyUp · Shop with awareness
      </footer>
    </main>
  )
}

function formatPrice(currency: string | undefined, price: number): string {
  if (currency && /^[€£₹₩₽₺₫¥$]+$/.test(currency)) {
    const amount = currency === '$' ? price.toFixed(2) : String(price)
    return `${currency}${amount}`
  }
  return [currency, price].filter(Boolean).join(' ')
}

function Feature({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <div className="flex gap-3">
      <Heart size={18} className="mt-1 shrink-0 text-pink-500" />

      <div>
        <h4 className="text-sm font-medium">{title}</h4>

        <p className="mt-1 text-xs leading-5 text-gray-500">
          {description}
        </p>
      </div>
    </div>
  )
}
