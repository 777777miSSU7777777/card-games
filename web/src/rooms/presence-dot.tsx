import './presence-dot.css';

interface PresenceDotProps {
  readonly online: boolean;
  /** Localized "online"/"offline" label used as the accessible name. */
  readonly label: string;
}

/** Small online/offline dot shared by the room member lists. */
export function PresenceDot({ online, label }: PresenceDotProps) {
  return (
    <span
      className={`presence-dot${online ? ' is-online' : ''}`}
      role="img"
      aria-label={label}
      title={label}
    />
  );
}
