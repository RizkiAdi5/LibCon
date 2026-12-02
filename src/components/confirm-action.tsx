import { Button, buttonVariants } from "@/components/ui/button";
import { ActionIcon } from "@/components/action-icon";
import { cn } from "@/lib/utils";

/**
 * Tindakan berbahaya dengan konfirmasi di halaman yang menyebut dampaknya
 * (Prinsip UX PRD §8) — tanpa JS: <details> membuka panel konfirmasi.
 */
export function ConfirmAction({
  action,
  fields,
  label,
  confirmLabel,
  impact,
  size,
}: {
  action: (formData: FormData) => Promise<void>;
  fields: Record<string, string>;
  label: string;
  confirmLabel: string;
  impact: string;
  /** "sm": tombol kecil di baris daftar, panel konfirmasi melayang supaya baris tidak melebar */
  size?: "sm";
}) {
  return (
    <details className="relative">
      <summary
        title={label}
        className={buttonVariants({ variant: size ? "ghost" : "outline", size, className: cn("cursor-pointer list-none", size && "text-destructive hover:text-destructive") })}
      >
        <ActionIcon label={label} />
        {label}
      </summary>
      <form
        action={action}
        className={cn("mt-2 max-w-sm space-y-2 rounded-md border border-destructive/50 p-3", size && "absolute right-0 z-20 w-72 bg-card shadow-lg")}
      >
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <p className="text-sm">{impact}</p>
        <Button type="submit" variant="destructive" size="sm">
          {confirmLabel}
        </Button>
      </form>
    </details>
  );
}
