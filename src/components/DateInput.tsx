import type { Day } from '../lib/types';
import { formatDay } from '../lib/dates';
import { useSettings } from '../state';

/**
 * A date field that writes the date in the format chosen in Settings. The browser's own date field
 * lies on top, invisible, so a tap or click still opens the system date picker.
 */
export function DateInput({
  value,
  onChange,
  className = '',
  label,
  placeholder = 'Pick a date',
}: {
  value: Day | null;
  onChange: (d: Day | null) => void;
  className?: string;
  label?: string;
  placeholder?: string;
}) {
  const { dateFormat } = useSettings();
  return (
    <span className={`dateinput ${className}`}>
      <span className={`dateinput-text${value ? '' : ' is-empty'}`} aria-hidden="true">
        {value ? formatDay(value, dateFormat) : placeholder}
      </span>
      <input
        type="date"
        aria-label={label}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker();
          } catch {
            // Older browsers open their picker on their own.
          }
        }}
      />
    </span>
  );
}
