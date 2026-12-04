import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../src/App";
import { ApiError, apiFetch } from "../src/api/client";

describe("Frontend bootstrap", () => {
  it("renders Shipment Portal title", () => {
    render(<App />);
    expect(screen.getByText(/Shipment Portal/i)).toBeInTheDocument();
  });

  it("normalizes API error envelopes", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        error: { code: "INVALID_STATE_TRANSITION", message: "Cannot void", details: null },
      }),
    });

    await expect(apiFetch("/shipments/1/void", { method: "POST" })).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      code: "INVALID_STATE_TRANSITION",
      message: "Cannot void",
    });
  });
});
