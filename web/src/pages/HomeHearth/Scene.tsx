import styles from './Scene.module.css'

// The old-photo look of some pictures on Home.
export const sepia = 'grayscale(0.7) sepia(0.45) contrast(1.05)'

// One scene of a picture made of scenes stacked top to bottom (chapters.jpg has three, heritage.jpg two), filling
// its box whatever the box's shape. Each scene is twice as wide as it is tall.
export function Scene({ image, of, at, old = false, className }: { image: string; of: number; at: number; old?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={`${styles.box} ${className ?? ''}`}>
      <span
        className={styles.scene}
        style={{
          backgroundImage: `url(${image})`,
          backgroundSize: `100% ${of * 100}%`,
          backgroundPositionY: of > 1 ? `${(at / (of - 1)) * 100}%` : '0',
          filter: old ? sepia : undefined,
        }}
      />
    </span>
  )
}
