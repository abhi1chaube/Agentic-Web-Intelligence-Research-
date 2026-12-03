import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "./App";

describe("WebMind app shell", () => {
  it("shows navigation and the empty dashboard state", () => {
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /WebMind AI/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /research, without the tab overload/i })).toBeInTheDocument();
  });
});

