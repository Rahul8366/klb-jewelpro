"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";

export type PickOption<T extends string> = { id: T; name: string };

/**
 * A text box that suggests saved names (parties, items) but also takes any
 * name typed in. Typing a saved name exactly picks it; anything else is a new
 * name (saved when the form is saved).
 */
export function PickOrType<T extends string>({
  options,
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
}: {
  options: PickOption<T>[];
  value: string;
  onChange: (text: string, id: T | "") => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
}) {
  const listId = useId();
  const picked = value.trim() ? options.find((o) => o.name.trim().toLowerCase() === value.trim().toLowerCase()) : undefined;
  return (
    <div className="grid gap-0.5">
      <Input
        list={listId}
        value={value}
        aria-label={ariaLabel}
        placeholder={placeholder}
        autoComplete="off"
        className={className}
        onChange={(e) => {
          const text = e.target.value;
          const match = options.find((o) => o.name.trim().toLowerCase() === text.trim().toLowerCase());
          onChange(text, match?.id ?? "");
        }}
      />
      <datalist id={listId}>
        {options.map((o) => <option key={o.id} value={o.name} />)}
      </datalist>
      {value.trim() && !picked && <span className="text-[10px] text-amber-600">New: saved when you save</span>}
    </div>
  );
}

/** The id for a typed name: the saved one, else undefined (to be created). */
export function idForName<T extends string>(options: PickOption<T>[] | undefined, name: string): T | undefined {
  const key = name.trim().toLowerCase();
  return key ? options?.find((o) => o.name.trim().toLowerCase() === key)?.id : undefined;
}
