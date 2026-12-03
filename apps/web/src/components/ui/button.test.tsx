import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Button } from "@/components/ui/button";

describe("Button", () => {
  it("renders a primary button by default", () => {
    render(<Button>Trace funds</Button>);
    const button = screen.getByRole("button", { name: "Trace funds" });
    expect(button.className).toContain("bg-accent");
  });

  it("supports rendering as a link via asChild", () => {
    render(
      <Button asChild variant="secondary">
        <a href="/login">Sign in</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Sign in" });
    expect(link.tagName).toBe("A");
    expect(link.className).toContain("bg-surface");
  });

  it("marks disabled buttons as non-interactive", () => {
    render(<Button disabled>Working…</Button>);
    expect(screen.getByRole("button", { name: "Working…" })).toBeDisabled();
  });
});
