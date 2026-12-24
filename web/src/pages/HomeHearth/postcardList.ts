import chapters from '../../assets/port-margot/chapters.jpg'
import square from '../../assets/port-margot/desktop.webp'
import dusk from '../../assets/port-margot/desktop-dark.webp'
import heritage from '../../assets/port-margot/heritage.jpg'
import hills from '../../assets/port-margot/landscape.webp'

// Home's postcards, in turn. For now the site's own pictures; family photos may take their place (owner, 2026-12-23).
// A whole picture is cropped at position; chapters.jpg (three scenes) and heritage.jpg (two) show one scene.
export type Postcard = { image: string; caption: string; sepia?: boolean } & ({ position: string } | { scene: { of: number; at: number } })

export const postcards: Postcard[] = [
  { image: square, position: '62% 60%', caption: 'Sunday in the square', sepia: true },
  { image: hills, position: '60% 70%', caption: 'The hills above town' },
  { image: chapters, scene: { of: 3, at: 0 }, caption: 'Under the mango tree' },
  { image: dusk, position: '50% 55%', caption: 'Evening in the square' },
  { image: chapters, scene: { of: 3, at: 2 }, caption: 'Sunday dinner' },
  { image: heritage, scene: { of: 2, at: 1 }, caption: 'The old street', sepia: true },
]
