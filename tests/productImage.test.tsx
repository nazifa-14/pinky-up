// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import ProductImage from '../src/sidepanel/ProductImage'

afterEach(cleanup)

describe('product image', () => {
  it('uses a contained image frame and falls back when the image fails', () => {
    const { container } = render(<ProductImage src="https://example.test/product.jpg" alt="Product" />)
    const frame = container.querySelector('.product-image-frame')
    const image = screen.getByAltText('Product')

    expect(frame).toBeTruthy()
    expect(image.className).toBe('product-image')
    fireEvent.error(image)

    expect(screen.queryByAltText('Product')).toBeNull()
    expect(screen.getByText('P')).toBeTruthy()
  })

  it('shows the fallback when no image is available', () => {
    render(<ProductImage />)
    expect(screen.getByText('P')).toBeTruthy()
  })
})
