// The Text card's text box: type the text the lamp shows and send it
// (Enter or Show). The lamp shows it at once, back from its clock, an effect
// or a drawing, in the text mode it comes back to. Mixed into
// YeelightCubeGradientCard (the Text card).
import { html, nothing } from "./lib/lit-all.js";

/** The longest text the lamp takes (set_custom_text). */
export const MAX_TEXT_LENGTH = 255;

// The text modes the lamp can come back to (the mode selector's).
const TEXT_MODES = new Set([
  "Solid Color",
  "Letter Gradient",
  "Column Gradient",
  "Row Gradient",
  "Angle Gradient",
  "Radial Gradient",
  "Letter Angle Gradient",
  "Letter Vertical Gradient",
  "Random Colors",
  "Repeating Colors",
]);

/** Whether the lamp shows its text now (not its clock, an effect, a drawing). */
export function lampShowsText(attrs) {
  return attrs?.content_mode === "Matrix" && TEXT_MODES.has(attrs?.mode);
}

/** The text mode a lamp goes back to for its text. */
export function textModeToShow(attrs) {
  if (TEXT_MODES.has(attrs?.mode)) return attrs.mode;
  return TEXT_MODES.has(attrs?.matrix_mode) ? attrs.matrix_mode : "Solid Color";
}

export const TextInputMixin = (Base) => class extends Base {
  /** The text in the box: the one being typed, the one just sent until
   * the lamp reports it, else the lamp's. */
  _textShown(attrs) {
    return this._textDraft ?? this._pendingText.value ?? attrs.custom_text ?? "";
  }

  /** The text box, or nothing when it is off. */
  _textInputTemplate() {
    if (this.config?.show_text_input === false) return nothing;
    const attrs = this._hass?.states?.[this._primaryEntity()]?.attributes || {};
    const value = this._textShown(attrs);
    const unchanged =
      this._textDraft == null ||
      (this._textDraft === (attrs.custom_text ?? "") && lampShowsText(attrs));
    return html`<form class="text-section" @submit=${this._onTextSubmit}>
      <input
        class="gc-text-input"
        type="text"
        maxlength=${MAX_TEXT_LENGTH}
        placeholder="Text to show on the lamp"
        aria-label="Text to show on the lamp"
        .value=${value}
        @input=${this._onTextInput}
        @keydown=${this._onTextKeyDown}
      />
      <button
        class="gc-text-send"
        type="submit"
        title=${lampShowsText(attrs) ? "Show this text" : "Show this text on the lamp (leaves its clock, effect or drawing)"}
        ?disabled=${this._textSending || unchanged}
      >Show</button>
    </form>`;
  }

  _onTextInput(event) {
    this._textDraft = event.currentTarget.value;
    this.requestUpdate();
  }

  // Escape goes back to the lamp's text.
  _onTextKeyDown(event) {
    if (event.key !== "Escape") return;
    this._textDraft = null;
    this.requestUpdate();
  }

  _onTextSubmit(event) {
    event.preventDefault();
    if (this._textDraft == null) return;
    this._sendText(this._textDraft);
  }

  /**
   * The text sent to every lamp of the card; a lamp showing its clock, an
   * effect or a drawing then shows it, in the text mode it comes back to.
   * The box keeps the text until the lamp reports it.
   */
  async _sendText(text) {
    const attrs = this._hass?.states?.[this._primaryEntity()]?.attributes || {};
    this._textSending = true;
    this._pendingText.hold(text);
    this.requestUpdate();
    try {
      await this.callServiceOnTargetEntities("set_custom_text", { text });
      if (!lampShowsText(attrs))
        await this.callServiceOnTargetEntities("set_mode", { mode: textModeToShow(attrs) });
      // Sent: shown until the lamp reports it (or for 5 s).
      if (this._textDraft === text) this._textDraft = null;
      if (this._pendingText.value === text) this._pendingText.set(text);
    } catch (error) {
      // Not sent (Home Assistant showed why): the typed text stays.
      if (this._pendingText.value === text) this._pendingText.clear();
      console.error("Error sending the text:", error);
    } finally {
      this._textSending = false;
      this._renderCard();
    }
  }
};
