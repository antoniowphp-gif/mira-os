import { useEffect, useState } from "react";
import { FeatureCard, WelcomeHero } from "@/components/auth/WelcomeArt";
import { OnboardingShell } from "@/components/onboarding/OnboardingShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SparklesFilled, PlugFilled, ZapFilled } from "@/components/ui/icons";
import { trackUmamiEvent } from "@/lib/analytics/umami";
import { useDesktopAuthSession } from "@/lib/auth/authClient";

export function SignInScreen() {
  const { error, isPending, data, createProfile, signInLocal } =
    useDesktopAuthSession();
  const [mode, setMode] = useState<"create" | "signIn">("create");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    trackUmamiEvent("local_profile_screen_viewed");
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError("");
    setIsSubmitting(true);
    try {
      if (mode === "create") {
        await createProfile({ name, email, password });
      } else {
        await signInLocal({ email, password });
      }
      trackUmamiEvent("local_profile_authenticated");
    } catch (caught) {
      setLocalError(caught instanceof Error ? caught.message : "Unable to continue.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (data) return null;
  const errorMessage = localError || error?.message || "";
  const isCreate = mode === "create";

  return (
    <div className="fixed inset-0 z-30 flex min-h-0 flex-col">
      <OnboardingShell>
        <div className="flex w-full flex-1 items-center justify-center px-5 py-8">
          <div className="w-full max-w-2xl rounded-2xl bg-background px-8 pt-9 pb-8 shadow-xs sm:px-10 sm:pt-10 sm:pb-9">
            <div className="flex flex-col items-center text-center">
              <WelcomeHero />
              <h1 className="mt-6 text-2xl font-semibold tracking-tight text-foreground">
                Welcome to miraOS
              </h1>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                {isCreate
                  ? "Create a local profile to continue. Workspace files and provider settings stay on this machine."
                  : "Sign in to your local miraOS profile. No MiraOS account or cloud credits are required."}
              </p>
            </div>

            <div className="mt-7 grid grid-cols-3 gap-3">
              <FeatureCard art={<SparklesFilled />} caption="Run end-to-end." delayMs={120} title="Agents" />
              <FeatureCard art={<PlugFilled />} caption="Wired in." delayMs={220} title="Apps" />
              <FeatureCard art={<ZapFilled />} caption="Yours forever." delayMs={320} title="Local" />
            </div>

            {errorMessage ? (
              <div className="mt-6 rounded-lg bg-destructive/8 px-3 py-2.5 text-sm text-destructive" role="alert">
                {errorMessage}
              </div>
            ) : null}

            <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
              {isCreate ? (
                <div className="space-y-2">
                  <Label htmlFor="local-name">Name</Label>
                  <Input id="local-name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required />
                </div>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="local-email">Email</Label>
                <Input id="local-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="local-password">Password</Label>
                <Input id="local-password" type="password" autoComplete={isCreate ? "new-password" : "current-password"} minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
              </div>
              <Button className="w-full" disabled={isSubmitting || isPending} size="lg" type="submit">
                {isSubmitting ? "Saving locally…" : isCreate ? "Create local profile" : "Continue locally"}
              </Button>
            </form>

            <div className="mt-4 text-center text-sm text-muted-foreground">
              <button className="underline underline-offset-4" type="button" onClick={() => { setMode(isCreate ? "signIn" : "create"); setLocalError(""); }}>
                {isCreate ? "Already have a local profile? Sign in" : "New to miraOS? Create a profile"}
              </button>
            </div>
          </div>
        </div>
      </OnboardingShell>
    </div>
  );
}
