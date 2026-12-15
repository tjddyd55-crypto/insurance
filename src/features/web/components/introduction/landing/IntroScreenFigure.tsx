import { introPrivacyNote } from '../../../config/introductionFeatureContent'

export type IntroScreenImage = {
  src: string
  alt: string
  width: number
  height: number
}

type IntroScreenFigureProps = {
  image: IntroScreenImage
  /** Hero 등 LCP 후보는 eager, 그 외 lazy */
  loading?: 'eager' | 'lazy'
  caption?: string
  className?: string
}

export function IntroScreenFigure({
  image,
  loading = 'lazy',
  caption,
  className = '',
}: IntroScreenFigureProps) {
  return (
    <figure
      className={['intro-landing-screen', className].filter(Boolean).join(' ')}
      style={{ aspectRatio: `${image.width} / ${image.height}` }}
    >
      <img
        className="intro-landing-screen__img"
        src={image.src}
        alt={image.alt}
        width={image.width}
        height={image.height}
        loading={loading}
        decoding="async"
      />
      {caption ? <figcaption className="intro-landing-screen__caption">{caption}</figcaption> : null}
      <p className="intro-landing-screen__privacy">{introPrivacyNote}</p>
    </figure>
  )
}