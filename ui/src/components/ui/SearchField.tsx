import { Search } from 'lucide-react';

interface SearchFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
  className?: string;
}

export function SearchField({ id, value, onChange, placeholder, label = 'Tìm kiếm', className = '' }: SearchFieldProps) {
  return (
    <label className={`search-control ui-search-field ${className}`.trim()}>
      <span className="visually-hidden">{label}</span>
      <Search aria-hidden="true" />
      <input id={id} type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} autoComplete="off" />
    </label>
  );
}
