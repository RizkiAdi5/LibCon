"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { ActionIcon } from "@/components/action-icon";
import { isSplitBusy, prefersReducedMotion, splitMs, startLoginSplit } from "@/components/auth/split-transition";
import { cn } from "@/lib/utils";
import { loginAction } from "./actions";

type Phase = "idle" | "loading" | "success";
type FieldErrors = { identifier?: string; password?: string };

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Salinan statis isi panel form untuk overlay split (nilai input ikut, password diganti titik). */
function snapshotLoginPanel(): string {
  const panel = document.querySelector<HTMLElement>("[data-login-right]");
  if (!panel) return "";
  const clone = panel.cloneNode(true) as HTMLElement;
  const live = panel.querySelectorAll("input");
  clone.querySelectorAll("input").forEach((input, i) => {
    input.setAttribute("value", input.type === "password" ? "********" : (live[i]?.value ?? ""));
  });
  return clone.innerHTML;
}

export function LoginForm() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  function shake() {
    const card = formRef.current?.closest<HTMLElement>('[data-slot="card"]');
    if (!card) return;
    card.classList.remove("login-shake");
    void card.offsetWidth; // ulang animasi kalau masih terpasang
    card.classList.add("login-shake");
    card.addEventListener("animationend", () => card.classList.remove("login-shake"), { once: true });
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (phase !== "idle" || isSplitBusy()) return; // cegah submit ganda

    const formData = new FormData(e.currentTarget);
    const errors: FieldErrors = {};
    if (!String(formData.get("identifier") ?? "").trim()) errors.identifier = "NPP atau email wajib diisi";
    if (!String(formData.get("password") ?? "")) errors.password = "Password wajib diisi";
    setFieldErrors(errors);
    setError(undefined);
    if (errors.identifier || errors.password) {
      shake();
      return;
    }

    setPhase("loading");
    let result;
    try {
      result = await loginAction({}, formData);
    } catch {
      result = { error: "Tidak bisa terhubung ke server. Periksa koneksi lalu coba lagi." };
    }
    if (!result.redirectTo) {
      setPhase("idle");
      setError(result.error ?? "Login gagal. Coba lagi.");
      shake();
      return;
    }

    if (prefersReducedMotion()) {
      router.push(result.redirectTo);
      return;
    }
    router.prefetch(result.redirectTo); // data dashboard mulai diambil selama animasi
    setPhase("success");
    await wait(splitMs("--split-shine"));
    startLoginSplit(snapshotLoginPanel(), result.redirectTo);
  }

  const busy = phase !== "idle";
  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-5">
      <div className="space-y-1.5">
        <Label htmlFor="identifier">NPP atau email</Label>
        <Input
          id="identifier"
          name="identifier"
          autoComplete="username"
          autoFocus
          aria-invalid={!!fieldErrors.identifier}
          aria-describedby={fieldErrors.identifier ? "identifier-error" : undefined}
          onChange={() => fieldErrors.identifier && setFieldErrors((f) => ({ ...f, identifier: undefined }))}
        />
        {fieldErrors.identifier && (
          <p id="identifier-error" className="text-xs text-destructive">
            {fieldErrors.identifier}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Password</Label>
          <a href="/lupa-password" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
            Lupa password?
          </a>
        </div>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          aria-invalid={!!fieldErrors.password}
          aria-describedby={fieldErrors.password ? "password-error" : undefined}
          onChange={() => fieldErrors.password && setFieldErrors((f) => ({ ...f, password: undefined }))}
        />
        {fieldErrors.password && (
          <p id="password-error" className="text-xs text-destructive">
            {fieldErrors.password}
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        type="submit"
        aria-disabled={busy}
        className={cn(
          "relative w-full overflow-hidden",
          busy && "pointer-events-none",
          phase === "success" && "login-shine bg-[#16a34a] text-white hover:bg-[#16a34a]",
        )}
      >
        {phase === "success" ? (
          "Berhasil"
        ) : (
          <>
            <span className={cn("inline-flex items-center gap-1.5", phase === "loading" && "invisible")}>
              <ActionIcon label="Masuk" />
              Masuk
            </span>
            {phase === "loading" && (
              <>
                <LoaderCircle className="absolute size-4 animate-spin" aria-hidden />
                <span className="sr-only">Memproses</span>
              </>
            )}
          </>
        )}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Lembaga belum terdaftar?{" "}
        <a href="/daftar" className="font-medium text-foreground hover:underline">
          Daftarkan lembaga
        </a>
      </p>
    </form>
  );
}
