// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import { createRef } from "react"
import { describe, expect, it } from "vitest"
import { PasswordInput } from "./password-input"

describe("PasswordInput", () => {
  it("hides the password until the eye button is pressed, then hides it again", () => {
    render(
      <>
        <label htmlFor="pw">Password</label>
        <PasswordInput id="pw" defaultValue="s3cret" />
      </>,
    )
    const input = screen.getByLabelText("Password") as HTMLInputElement
    expect(input.type).toBe("password")

    fireEvent.click(screen.getByRole("button", { name: "Show password" }))
    expect(input.type).toBe("text")
    expect(screen.getByRole("button", { name: "Hide password" }).getAttribute("aria-pressed")).toBe("true")

    fireEvent.click(screen.getByRole("button", { name: "Hide password" }))
    expect(input.type).toBe("password")
    expect(input.value).toBe("s3cret")
  })

  it("never submits the form and passes the ref through (react-hook-form)", () => {
    const ref = createRef<HTMLInputElement>()
    let submitted = false
    render(
      <form onSubmit={(e) => { e.preventDefault(); submitted = true }}>
        <PasswordInput id="pw" ref={ref} />
      </form>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Show password" }))
    expect(submitted).toBe(false)
    expect(ref.current).toBeInstanceOf(HTMLInputElement)
    expect(ref.current?.getAttribute("spellcheck")).toBe("false")
  })
})
