import { useEffect, useState } from 'react'

interface ProductImageProps {
  src?: string
  alt?: string
  className?: string
}

export default function ProductImage({
  src,
  alt = '',
  className = '',
}: ProductImageProps) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [src])

  return (
    <div className={`product-image-frame ${className}`.trim()}>
      {src && !failed
        ? <img src={src} alt={alt} className="product-image" onError={() => setFailed(true)} />
        : <div className="image-placeholder" aria-hidden="true">P</div>}
    </div>
  )
}
