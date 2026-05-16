import { useId } from "react";
import { Input } from "@/components/ui/input";

type Option = { id: string; label: string };

type Props = {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  placeholder?: string;
  className?: string;
};

/**
 * Kombiniertes Eingabefeld für „Was gemacht":
 * - Freier Text-Input mit nativem Auto-complete via <datalist>.
 * - Funktioniert zuverlässig auf Desktop und Mobile (iOS/Android).
 * - Neue Begriffe werden beim Speichern in der DB ergänzt (siehe ensureWorkDescription).
 */
export default function WorkDescriptionCombobox({
  value, onChange, options, placeholder = "Auswählen oder tippen…", className,
}: Props) {
  const listId = useId();
  return (
    <>
      <Input
        list={listId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={className}
        autoComplete="off"
      />
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o.id} value={o.label} />
        ))}
      </datalist>
    </>
  );
}
