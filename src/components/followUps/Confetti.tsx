import styles from './followUps.module.css'

const COLOURS = ['#B9472E', '#2F6B8A', '#5B7A3A', '#7A4E86', '#F2A48F']

/** Decoration only; hidden for people who ask for reduced motion. */
export function Confetti() {
  return (
    <div aria-hidden="true">
      {Array.from({ length: 50 }, (_, i) => (
        <i key={i} className={styles.confetti}
          style={{ left: `${(i * 37) % 100}vw`, background: COLOURS[i % 5], animationDelay: `${(i % 9) / 20}s` }} />
      ))}
    </div>
  )
}
