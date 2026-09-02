import type { ReactNode } from 'react';

export interface SegmentedTab<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

interface SegmentedTabsProps<T extends string> {
  value: T;
  items: SegmentedTab<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  dataAttribute?: `data-${string}`;
}

export function SegmentedTabs<T extends string>({ value, items, onChange, ariaLabel, className = '', dataAttribute }: SegmentedTabsProps<T>) {
  return (
    <div className={`ui-segmented-tabs ${className}`.trim()} role="group" aria-label={ariaLabel}>
      {items.map((item) => {
        const data = dataAttribute ? { [dataAttribute]: item.value } : {};
        return (
          <button
            className={value === item.value ? 'is-active' : ''}
            type="button"
            onClick={() => onChange(item.value)}
            aria-label={item.label}
            aria-pressed={value === item.value}
            key={item.value}
            {...data}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
