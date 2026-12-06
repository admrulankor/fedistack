import { buttonClasses, Card } from "@fedistack/ui";
import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <Card className="space-y-6 p-8">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Fedistack MVP 0.1
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Federated Publishing &amp; Newsletter Platform
          </h1>
          <p className="text-base text-slate-600">
            Publish independent journalism, cultivate reader memberships, and
            federate over the open social web without vendor lock-in.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link href="/login" className={buttonClasses({ variant: "primary" })}>
            Sign in with Magic Link
          </Link>
          <Link
            href="/dashboard"
            className={buttonClasses({ variant: "secondary" })}
          >
            Open Dashboard
          </Link>
        </div>
      </Card>
    </main>
  );
}
