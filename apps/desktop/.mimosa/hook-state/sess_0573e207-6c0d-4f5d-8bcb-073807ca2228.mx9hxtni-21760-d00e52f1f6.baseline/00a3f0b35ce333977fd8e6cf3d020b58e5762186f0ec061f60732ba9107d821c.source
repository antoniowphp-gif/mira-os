import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useSetAtom } from "jotai";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { overlayOpenCountAtom } from "@/components/layout/shell/overlay-presence";
import { Button } from "@/components/ui/button";
import { GitBranch, Loader2, X } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import {
  importWorkspaceSkillFromGithub,
  previewWorkspaceSkillsFromGithub,
} from "@/lib/remoteApiClient";

type GithubSkillCandidate =
  Awaited<ReturnType<typeof previewWorkspaceSkillsFromGithub>>[number];

export function GithubSkillImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (name: string, replaced: boolean) => void | Promise<void>;
}) {
  const setOverlayCount = useSetAtom(overlayOpenCountAtom);
  const [url, setUrl] = useState("");
  const [ref, setRef] = useState("");
  const [candidates, setCandidates] = useState<GithubSkillCandidate[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState("");

  const busy = previewing || installing;
  const selected = useMemo(
    () => candidates.find((candidate) => candidate.skillPath === selectedPath) ?? null,
    [candidates, selectedPath],
  );

  useEffect(() => {
    if (!open) return;
    setOverlayCount((count) => count + 1);
    return () => setOverlayCount((count) => Math.max(0, count - 1));
  }, [open, setOverlayCount]);

  useEffect(() => {
    if (!open) {
      setUrl("");
      setRef("");
      setCandidates([]);
      setSelectedPath(null);
      setPreviewing(false);
      setInstalling(false);
      setError("");
    }
  }, [open]);

  const preview = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedUrl = url.trim();
    if (!trimmedUrl || busy) return;
    setError("");
    setCandidates([]);
    setSelectedPath(null);
    setPreviewing(true);
    try {
      const result = await previewWorkspaceSkillsFromGithub({
        url: trimmedUrl,
        ...(ref.trim() ? { ref: ref.trim() } : {}),
      });
      setCandidates(result);
      if (result.length === 1) {
        setSelectedPath(result[0].skillPath);
      }
      if (result.length === 0) {
        setError("No installable SKILL.md files were found in that repository.");
      }
    } catch (previewError) {
      setError(
        previewError instanceof Error
          ? previewError.message
          : "Couldn't inspect that GitHub repository.",
      );
    } finally {
      setPreviewing(false);
    }
  };

  const install = async () => {
    if (!selected || busy) return;
    setError("");
    setInstalling(true);
    try {
      const result = await importWorkspaceSkillFromGithub({
        url: url.trim(),
        ...(ref.trim() ? { ref: ref.trim() } : {}),
        skillPath: selected.skillPath,
      });
      await onImported(result.name, result.replaced);
      toast.success(`${result.name} ${result.replaced ? "updated" : "installed"}`);
      onOpenChange(false);
    } catch (installError) {
      setError(
        installError instanceof Error
          ? installError.message
          : "Couldn't install that GitHub skill.",
      );
    } finally {
      setInstalling(false);
    }
  };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-[90] bg-foreground/25 ease-emphasized data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup className="fixed top-[12%] left-1/2 z-[100] flex max-h-[76vh] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-border bg-popover shadow-2xl outline-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0">
          <header className="flex shrink-0 items-center gap-2 border-b border-border px-5 py-4">
            <GitBranch className="size-4 text-muted-foreground" />
            <DialogPrimitive.Title className="min-w-0 flex-1 font-semibold text-base text-foreground">
              Import skill from GitHub
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Close"
              className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" />
            </DialogPrimitive.Close>
          </header>

          <form className="flex min-h-0 flex-1 flex-col" onSubmit={preview}>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <p className="text-sm leading-5 text-muted-foreground">
                Paste a public repository, folder, or SKILL.md URL. Review the
                discovered files before adding them to this workspace.
              </p>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-foreground">
                  GitHub URL
                </span>
                <Input
                  autoFocus
                  autoComplete="url"
                  placeholder="https://github.com/owner/repository"
                  value={url}
                  onChange={(event) => {
                    setUrl(event.target.value);
                    setCandidates([]);
                    setSelectedPath(null);
                    setError("");
                  }}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-foreground">
                  Branch or ref <span className="font-normal text-muted-foreground">optional</span>
                </span>
                <Input
                  placeholder="main"
                  value={ref}
                  onChange={(event) => {
                    setRef(event.target.value);
                    setCandidates([]);
                    setSelectedPath(null);
                  }}
                />
              </label>
              {candidates.length > 0 ? (
                <section aria-label="Discovered skills" className="space-y-2">
                  <p className="text-xs font-medium text-foreground">
                    {candidates.length === 1
                      ? "Skill found"
                      : `${candidates.length} skills found — choose one`}
                  </p>
                  <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                    {candidates.map((candidate) => (
                      <li key={candidate.skillPath}>
                        <button
                          aria-pressed={candidate.skillPath === selectedPath}
                          className="w-full px-3 py-2.5 text-left transition-colors aria-pressed:bg-accent hover:bg-accent/70"
                          onClick={() => setSelectedPath(candidate.skillPath)}
                          type="button"
                        >
                          <span className="block truncate text-sm font-medium text-foreground">
                            {candidate.name}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {candidate.description}
                          </span>
                          <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground/80">
                            {candidate.skillPath} · {candidate.files.length} files
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {selected ? (
                    <details className="rounded-lg border border-border px-3 py-2">
                      <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                        Preview included files
                      </summary>
                      <ul className="mt-2 max-h-24 space-y-1 overflow-y-auto font-mono text-[11px] text-muted-foreground">
                        {selected.files.map((file) => (
                          <li className="truncate" key={file.path}>
                            {file.path}
                          </li>
                        ))}
                      </ul>
                      {selected.body_preview.trim() ? (
                        <pre className="mt-2 max-h-28 overflow-auto whitespace-pre-wrap border-t border-border pt-2 text-[11px] leading-4 text-foreground/75">
                          {selected.body_preview}
                        </pre>
                      ) : null}
                    </details>
                  ) : null}
                </section>
              ) : null}
              {error ? (
                <p role="alert" className="text-xs leading-5 text-destructive">
                  {error}
                </p>
              ) : null}
            </div>

            <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-5 py-3">
              <span className="text-xs text-muted-foreground">
                {selected
                  ? `Selected: ${selected.id}`
                  : "GitHub repository contents stay in this workspace."}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                {candidates.length > 0 ? (
                  <Button
                    disabled={!selected || busy}
                    onClick={() => void install()}
                    size="sm"
                    type="button"
                  >
                    {installing ? <Loader2 className="size-3.5 animate-spin" /> : null}
                    {installing ? "Installing…" : "Install skill"}
                  </Button>
                ) : (
                  <Button
                    disabled={!url.trim() || busy}
                    size="sm"
                    type="submit"
                  >
                    {previewing ? <Loader2 className="size-3.5 animate-spin" /> : null}
                    {previewing ? "Checking…" : "Preview"}
                  </Button>
                )}
              </div>
            </footer>
          </form>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
