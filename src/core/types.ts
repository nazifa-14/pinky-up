//before web extension extracts information from a website product page
//it needs to know what information to extract from the product page
//this file defines the types of information that can be extracted from a product page (TypeScript interface)

export interface Product {
    retailer: string
    title: string
    brand?: string

    price?: number
    currency?: string

    size?: string
    quantity?: number
    quantityUnit?: string

    ingredients?: string[]
    materials?: string[]

    imageUrl?: string
    productUrl: string
    asin?: string
}
// ? means optional property

