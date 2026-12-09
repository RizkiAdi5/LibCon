import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { LoginForm } from "./login-form";

/** Kartu login — dipakai halaman /login dan overlay animasi logout (split-transition.tsx). */
export function LoginCard() {
  return (
    <main className="flex flex-1 items-center justify-center p-4 sm:p-8">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">Masuk ke LibCon</CardTitle>
          <CardDescription>Gunakan NPP atau email beserta password akun kamu.</CardDescription>
        </CardHeader>
        <CardContent>
          <LoginForm />
        </CardContent>
      </Card>
    </main>
  );
}
