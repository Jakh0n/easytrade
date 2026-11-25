"use client";

import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ExposureMode } from "@/lib/api";

export interface BookSettings {
  capital: number;
  positionsPerLeg: number;
  exposure: ExposureMode;
  interval: "4h" | "1d";
}

interface BookControlsProps {
  settings: BookSettings;
  onChange: (settings: BookSettings) => void;
}

const LEG_OPTIONS = [2, 3, 4, 5, 6];

const EXPOSURE_LABELS: Record<ExposureMode, string> = {
  market_neutral: "Market neutral",
  long_only: "Faqat long",
  short_only: "Faqat short",
};

export function BookControls({ settings, onChange }: BookControlsProps) {
  const update = (patch: Partial<BookSettings>): void => {
    onChange({ ...settings, ...patch });
  };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-2">
        <label
          htmlFor="book-capital"
          className="text-sm text-muted-foreground"
        >
          Kapital
        </label>
        <Input
          id="book-capital"
          type="number"
          min={100}
          step={100}
          value={settings.capital}
          onChange={(event) =>
            update({ capital: Number(event.target.value) || 0 })
          }
          className="h-8 w-28"
        />
      </div>

      <Select
        value={settings.interval}
        onValueChange={(value) =>
          update({ interval: value as BookSettings["interval"] })
        }
      >
        <SelectTrigger size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="1d">Kunlik · haftalik rebalans</SelectItem>
          <SelectItem value="4h">4 soatlik</SelectItem>
        </SelectContent>
      </Select>

      <Select
        value={String(settings.positionsPerLeg)}
        onValueChange={(value) => update({ positionsPerLeg: Number(value) })}
      >
        <SelectTrigger size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {LEG_OPTIONS.map((count) => (
            <SelectItem key={count} value={String(count)}>
              Har legda {count} ta
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={settings.exposure}
        onValueChange={(value) => update({ exposure: value as ExposureMode })}
      >
        <SelectTrigger size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(EXPOSURE_LABELS).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
