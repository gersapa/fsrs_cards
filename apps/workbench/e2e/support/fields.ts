import { expect, type Locator } from "@playwright/test";

/**
 * Field-editor helpers for the Markdown field. The editor exposes its
 * CodeMirror view on the content element and mirrors the raw source in
 * `data-field-value`, so tests can assert the stored text even while links are
 * rendered with their syntax hidden.
 */

interface TestEditorView {
  state: {
    doc: { toString(): string; length: number };
    selection: { main: { from: number; to: number } };
  };
  dispatch(spec: unknown): void;
  focus(): void;
}

export async function fieldValue(field: Locator): Promise<string> {
  return field.evaluate((element) => {
    const view = (element as HTMLElement & { __cmView?: TestEditorView })
      .__cmView;
    return view === undefined ? "" : view.state.doc.toString();
  });
}

export async function setFieldValue(
  field: Locator,
  value: string,
): Promise<void> {
  await field.click();
  await field.evaluate((element, next) => {
    const view = (element as HTMLElement & { __cmView?: TestEditorView })
      .__cmView;
    if (view === undefined) {
      throw new Error("The field editor view is unavailable.");
    }
    view.focus();
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: next },
    });
  }, value);
}

export async function selectFieldRange(
  field: Locator,
  start: number,
  end = start,
): Promise<void> {
  await field.evaluate(
    (element, range) => {
      const view = (element as HTMLElement & { __cmView?: TestEditorView })
        .__cmView;
      if (view === undefined) {
        throw new Error("The field editor view is unavailable.");
      }
      view.focus();
      view.dispatch({ selection: { anchor: range.start, head: range.end } });
    },
    { start, end },
  );
}

export async function expectFieldValue(
  field: Locator,
  expected: string | RegExp,
): Promise<void> {
  await expect(field).toHaveAttribute("data-field-value", expected);
}

/** Dispatch an HTML paste, for a CodeMirror field. */
export async function pasteHtml(
  field: Locator,
  html: string,
  text = "",
): Promise<void> {
  await field.click();
  await field.evaluate(
    (element, payload) => {
      const data = new DataTransfer();
      data.setData("text/html", payload.html);
      if (payload.text !== "") {
        data.setData("text/plain", payload.text);
      }
      element.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
    },
    { html, text },
  );
}

/** Dispatch a plain-text paste, for a textarea or a CodeMirror field. */
export async function pasteText(
  field: Locator,
  text: string,
): Promise<void> {
  await field.click();
  await field.evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
  }, text);
}
