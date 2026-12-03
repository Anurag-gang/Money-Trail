import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NetworkFallback } from "@/components/landing/network-fallback";

describe("NetworkFallback", () => {
  it("exposes the transaction trail as an accessible image", () => {
    render(<NetworkFallback className="h-40" />);

    const image = screen.getByRole("img", {
      name: /transaction trail from an origin account/i,
    });
    expect(image).toBeInTheDocument();
    expect(image.querySelectorAll("circle").length).toBeGreaterThan(10);
    expect(image.querySelectorAll("line").length).toBeGreaterThan(10);
  });
});
