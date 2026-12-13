import { afterEach, beforeEach, expect, test } from "@jest/globals";
import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { Formik } from "formik";
import FormikDateTime from "./FormikDateTime";

let container: HTMLDivElement;
let formValue: unknown;

const ValueProbe = ({ value }: { value: unknown }) => {
  formValue = value;
  return null;
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  ReactDOM.unmountComponentAtNode(container);
  container.remove();
});

async function render(initial: string | null, clearable = true) {
  await act(async () => {
    ReactDOM.render(
      <Formik initialValues={{ end: initial }} onSubmit={() => {}}>
        {({ values }) => (
          <>
            <FormikDateTime name='end' label='End' clearable={clearable} emptyText='No end time' />
            <ValueProbe value={values.end} />
          </>
        )}
      </Formik>,
      container
    );
  });
}

const input = () => container.querySelector("input") as HTMLInputElement;
const clearButton = () =>
  Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Clear");

test("shows the date and a Clear button when a date is set", async () => {
  await render("2026-11-01T10:30:00.000Z");
  expect(input().value).toBe("2026-11-01T10:30");
  expect(clearButton()).toBeDefined();
  expect(container.textContent).not.toContain("No end time");
});

test("Clear sets the value to empty and shows the empty text", async () => {
  await render("2026-11-01T10:30:00.000Z");
  await act(async () => {
    clearButton()!.click();
  });
  expect(formValue).toBe("");
  expect(input().value).toBe("");
  expect(clearButton()).toBeUndefined();
  expect(container.textContent).toContain("No end time");
});

test("renders a null value without a crash", async () => {
  await render(null);
  expect(input().value).toBe("");
  expect(container.textContent).toContain("No end time");
});

test("hides the Clear button when clearable is not set", async () => {
  await render("2026-11-01T10:30:00.000Z", false);
  expect(clearButton()).toBeUndefined();
});
