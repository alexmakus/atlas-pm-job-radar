import { WORKPLACE_TYPES, type WorkplaceType } from '@radar/shared';

const GLYPHS: Record<WorkplaceType, string> = {
  // A house, a house and an office, an office, and dashes.
  remote: 'M12 3 3 10.6V20a1 1 0 0 0 1 1h5.5v-6h5v6H20a1 1 0 0 0 1-1v-9.4z',
  hybrid:
    'M8 7l-6 5v8a1 1 0 0 0 1 1h9v-9.6zM14 3a1 1 0 0 0-1 1v5.6l1.2 1V21H21a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1zM16.5 7H19v2.5h-2.5zM16.5 12H19v2.5h-2.5z',
  onsite:
    'M5 3a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h4.5v-4h5v4H19a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1zM7.5 6.5H10V9H7.5zM14 6.5h2.5V9H14zM7.5 11.5H10V14H7.5zM14 11.5h2.5V14H14z',
  unknown: 'M4 10.5h4v3H4zM10 10.5h4v3h-4zM16 10.5h4v3h-4z',
};

const known = (type: string): WorkplaceType =>
  WORKPLACE_TYPES.find((option) => option === type) ?? 'unknown';

/** Sets the workplace's colours for everything inside (styles.css). */
export const workplaceClass = (type: string) => `workplace-${known(type)}`;

/** Needs `workplaceClass` around it. The text beside it has to name the workplace. */
export function WorkplaceTile({ type }: { type: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-9 flex-none items-center justify-center rounded-control border border-(--edge) bg-(--fill) text-(--on-fill)"
    >
      <svg viewBox="0 0 24 24" className="size-5 flex-none fill-current" fillRule="evenodd">
        <path d={GLYPHS[known(type)]} />
      </svg>
    </span>
  );
}
