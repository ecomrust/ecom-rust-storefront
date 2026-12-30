"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Banner, Button, ButtonLink, Card, Field } from "@/components/ui";
import { networkError } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { errorCopy } from "@/i18n";
import { passwordValid, signInHref } from "@/lib/account";
import { register, requestPasswordReset, resetPassword, signIn } from "@/lib/actions/account";
import { emailValid } from "@/lib/checkout/input";
import type { ActionError, ActionResult } from "@/types/action";

type Kind = "signIn" | "register" | "forgot" | "reset";
type Name = "first_name" | "last_name" | "email" | "password";

const FIELDS: Record<Kind, Name[]> = {
  signIn: ["email", "password"],
  register: ["first_name", "last_name", "email", "password"],
  forgot: ["email"],
  reset: ["password"],
};

export function AuthForm({ kind, next, token: initialToken }: { kind: Kind; next?: string; token?: string }) {
  const { base, t } = useStore();
  const a = t.account;
  const router = useRouter();
  const [token] = useState(initialToken);
  const [values, setValues] = useState<Record<Name, string>>({ first_name: "", last_name: "", email: "", password: "" });
  const [errors, setErrors] = useState<Partial<Record<Name, string>>>({});
  const [error, setError] = useState<ActionError | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    if (kind === "reset" && window.location.search) {
      // A null state lets Next.js adopt the clean URL as its own.
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [kind]);

  const copy = {
    signIn: { help: a.signInHelp, submit: a.signIn, busy: a.signingIn, loading: a.loadingSignIn, error: a.signInError },
    register: { help: a.registerHelp, submit: a.create, busy: a.creating, loading: a.loadingRegister, error: a.registerError },
    forgot: { help: a.forgotHelp, submit: a.sendReset, busy: a.sendingReset, loading: a.loadingForgot, error: a.forgotError },
    reset: { help: a.resetHelp, submit: a.reset, busy: a.resetting, loading: a.loadingReset, error: a.resetError },
  }[kind];
  const fields = FIELDS[kind];
  const labels: Record<Name, string> = {
    first_name: a.firstName,
    last_name: a.lastName,
    email: a.email,
    password: kind === "reset" ? a.newPassword : a.password,
  };
  const autocomplete: Record<Name, string> = {
    first_name: "given-name",
    last_name: "family-name",
    email: "email",
    password: kind === "signIn" ? "current-password" : "new-password",
  };

  const problem = (field: Name): string | undefined => {
    const value = values[field];
    if (field === "email") return emailValid(value) ? undefined : t.checkout.invalid.email;
    if (field === "password") {
      if (kind === "signIn") return value ? undefined : t.checkout.invalid.required;
      return passwordValid(value) ? undefined : a.invalidPassword;
    }
    return value.trim() ? undefined : t.checkout.invalid.required;
  };

  const call = (): Promise<ActionResult<string | null>> => {
    const { email, password, first_name, last_name } = values;
    if (kind === "signIn") return signIn({ email, password, next });
    if (kind === "register") return register({ email, password, first_name, last_name, next });
    if (kind === "forgot") return requestPasswordReset(email);
    return resetPassword({ token: token!, password });
  };

  async function submit() {
    if (busy.current) return;
    const found = Object.fromEntries(fields.flatMap((f) => (problem(f) ? [[f, problem(f)]] : [])));
    setErrors(found);
    setError(null);
    const first = fields.find((f) => found[f]);
    if (first) return document.getElementById(first)?.focus();
    busy.current = true;
    setPending(true);
    const result = await call().catch(() => ({ ok: false as const, error: networkError }));
    if (result.ok && result.data) return router.replace(result.data);
    busy.current = false;
    setPending(false);
    if (result.ok) return setSent(true);
    const mapped: Partial<Record<Name, string>> = {};
    for (const f of fields) {
      const message = result.error.fields[f]?.join(", ");
      if (message) mapped[f] = f === "email" && message.includes("already used") ? a.emailTaken : f === "password" ? a.invalidPassword : message;
    }
    setErrors(mapped);
    setError(result.error);
  }

  const link = (href: string, label: string) => (
    <Link href={href} className="inline-flex min-h-11 items-center underline">
      {label}
    </Link>
  );
  const links: Record<Kind, ReactNode> = {
    signIn: (
      <>
        {link(`${base}/account/forgot-password`, a.forgot)}
        {link(`${base}/account/register${next ? `?next=${encodeURIComponent(next)}` : ""}`, a.create)}
      </>
    ),
    register: link(signInHref(base, next), a.haveAccount),
    forgot: link(`${base}/account`, a.backToSignIn),
    reset: null,
  };

  if (kind === "reset" && (!token || error?.code === "invalid_reset_token")) {
    return (
      <Card className="flex flex-col gap-4">
        <Banner>{t.errors.invalid_reset_token}</Banner>
        <ButtonLink href={`${base}/account/forgot-password`} variant="primary">
          {a.newLink}
        </ButtonLink>
      </Card>
    );
  }

  const blank = fields.every((f) => !values[f]);
  const known = error && ["invalid_credentials", "rate_limit_exceeded"].includes(error.code);
  return (
    <Card className="flex flex-col gap-4">
      {sent ? (
        <p role="status" className="rounded-md bg-success-surface p-4 text-success">
          {a.resetSent}
        </p>
      ) : (
        <form
          noValidate
          method="post"
          aria-busy={pending || undefined}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {blank && <p className="text-label text-muted">{copy.help}</p>}
          {error && <Banner>{known ? errorCopy(t, error.code) : copy.error}</Banner>}
          {fields.map((f) => (
            <Field
              key={f}
              id={f}
              name={f}
              type={f === "email" || f === "password" ? f : "text"}
              label={labels[f]}
              autoComplete={autocomplete[f]}
              required
              maxLength={f === "password" ? undefined : f === "email" ? 254 : 200}
              value={values[f]}
              error={errors[f]}
              onChange={(e) => {
                setValues((v) => ({ ...v, [f]: e.target.value }));
                setErrors(({ [f]: _gone, ...rest }) => rest);
              }}
            />
          ))}
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? copy.busy : copy.submit}
          </Button>
          <p role="status" className={pending ? "text-label text-muted" : "sr-only"}>
            {pending ? copy.loading : ""}
          </p>
        </form>
      )}
      {links[kind] && <div className="flex flex-wrap justify-between gap-2">{links[kind]}</div>}
    </Card>
  );
}
