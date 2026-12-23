"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { Panel } from "@/components/ui/Panel";
import { Skeleton } from "@/components/ui/Skeleton";
import { button, field } from "@/components/ui/styles";
import { useAccount, useAccountActions } from "@/hooks/useAccount";
import { signInSchema, signUpSchema, type Credentials } from "@/lib/account/types";

export function AccountPanel() {
  const { data, isPending } = useAccount();
  return (
    <Panel title={data?.username ? `Hola, ${data.username}` : "Tu partida"}>
      {isPending ? (
        <div className="grid gap-3">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
      ) : data?.username ? (
        <SignedIn />
      ) : (
        <>
          <p className="mb-4 text-pretty">
            Lo que descubres se guarda solo en este navegador.
            {data?.enabled
              ? " Con una cuenta lo tendrás en todos tus dispositivos."
              : " Las cuentas no están disponibles ahora mismo."}
          </p>
          {data?.enabled && <Enter />}
        </>
      )}
    </Panel>
  );
}

function Enter() {
  const [isNew, setNew] = useState(false);
  const { signIn, signUp } = useAccountActions();
  const action = isNew ? signUp : signIn;
  const { register, handleSubmit, formState } = useForm<Credentials>({
    resolver: zodResolver(isNew ? signUpSchema : signInSchema),
    defaultValues: { username: "", password: "" },
  });
  const { errors } = formState;
  return (
    <form noValidate onSubmit={handleSubmit((data) => action.mutate(data))} className="grid gap-3">
      <label className="font-bold">
        Usuario
        <input
          {...register("username")}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={Boolean(errors.username)}
          className={field("mt-1 font-normal")}
        />
      </label>
      {errors.username && <Problem>{errors.username.message}</Problem>}
      <label className="font-bold">
        Contraseña
        <input
          {...register("password")}
          type="password"
          autoComplete={isNew ? "new-password" : "current-password"}
          aria-invalid={Boolean(errors.password)}
          className={field("mt-1 font-normal")}
        />
      </label>
      {errors.password && <Problem>{errors.password.message}</Problem>}
      {action.error && <Problem>{action.error.message}</Problem>}
      <button type="submit" disabled={action.isPending} className={button("brand", "mt-1")}>
        {isNew ? "Crear cuenta" : "Entrar"}
      </button>
      <button
        type="button"
        onClick={() => {
          action.reset();
          setNew(!isNew);
        }}
        className={button("ghost")}
      >
        {isNew ? "Ya tengo cuenta" : "Crear una cuenta"}
      </button>
    </form>
  );
}

function SignedIn() {
  const [removing, setRemoving] = useState(false);
  const { signOut, remove } = useAccountActions();
  const { register, handleSubmit } = useForm<{ password: string }>({ defaultValues: { password: "" } });
  return (
    <div className="grid gap-3">
      <p>
        Tu partida se guarda en tu cuenta. Entra con ella en otro dispositivo para seguir donde lo dejaste.
      </p>
      {signOut.error && <Problem>{signOut.error.message}</Problem>}
      <button
        type="button"
        disabled={signOut.isPending}
        onClick={() => signOut.mutate()}
        className={button()}
      >
        Cerrar sesión
      </button>
      {removing ? (
        <form
          onSubmit={handleSubmit(({ password }) => remove.mutate(password))}
          className="mt-2 grid gap-3 rounded-xl border border-line p-4"
        >
          <p>Se borrarán tu cuenta y tu partida, y no se pueden recuperar.</p>
          <label className="font-bold">
            Escribe tu contraseña
            <input
              {...register("password")}
              type="password"
              autoComplete="current-password"
              className={field("mt-1 font-normal")}
            />
          </label>
          {remove.error && <Problem>{remove.error.message}</Problem>}
          <button type="submit" disabled={remove.isPending} className={button("danger")}>
            Borrar mi cuenta
          </button>
          <button type="button" onClick={() => setRemoving(false)} className={button("ghost")}>
            Cancelar
          </button>
        </form>
      ) : (
        <button type="button" onClick={() => setRemoving(true)} className={button("ghost", "text-muted")}>
          Borrar mi cuenta…
        </button>
      )}
    </div>
  );
}

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-sm font-bold text-brand">
      {children}
    </p>
  );
}
