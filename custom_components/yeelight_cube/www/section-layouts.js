/**
 * <yc-sections>: a card's sections (Draw's color sections, the Lamp
 * Preview's adjustment categories) in one of the shared layouts. Every card
 * gets every layout:
 *
 *   side           cards side by side (width; click-to-zoom a card; the
 *                  row scrolls by dragging it, mouse or finger)
 *   carousel       one section at a time with arrows and dots
 *   tabs           the shared tab bar over the open section
 *   dropdown       a select over the chosen section
 *   preview-hover  small previews, one opening at full size (<yc-preview-hover>)
 *   grouped        an accordion of section cards (one open at a time)
 *   radial         a half-wheel of section icons beside the open section
 *   categories     a column of section icons beside the open section
 *   compact        every section in one panel, one after another (each
 *                  led by a small header, or none: headers false)
 *
 *   html`<yc-sections
 *     layout="tabs"
 *     .sections=${[{
 *       key, title,
 *       icon,          // emoji (grouped, radial, categories, compact;
 *                      // tabs: tabIcons)
 *       description,   // grouped
 *       marked,        // true / false: a change dot (undefined: none)
 *       empty,         // no content: the empty label instead
 *       action,        // (layout) => a template beside the title (a reset),
 *                      // or nothing when there is none to show
 *       content,       // a template, or (layout) => a template
 *     }]}
 *     .options=${{
 *       style,         // "subtle" | "flat" | "filled": the section cards
 *       bordered,      // a border around each section's content
 *       width, zoom,   // side: card width (%), click-to-zoom
 *       radius,        // side / carousel: corner radius (px)
 *       buttonShape, wrap,  // carousel arrows, wrap-around navigation
 *       overlay,       // preview-hover: the open section floats over
 *       contentStyles, // preview-hover: the content's own stylesheet
 *       tabIcons,      // tabs: the sections' icons in the tab bar
 *       headers,       // compact: each section's header (default true)
 *       label,         // the sections' name (tab bar, select)
 *       emptyLabel,    // shown for an empty section
 *     }}
 *   ></yc-sections>`
 *
 * Which section is open (a tab, the dropdown, the carousel, the wheel or
 * the icon column), the expanded accordion card and the zoomed side card
 * are the component's own state. It renders in the card's light DOM, so the
 * card includes sectionLayoutStyles (and styles the contents it passes).
 */
import { LitElement, html, nothing, svg } from "./lib/lit-all.js";
import { defineOnce } from "./card-registration.js";
import { tabBar } from "./tab-bar.js";
import { renderCarousel } from "./carousel-utils.js";
import "./preview-hover.js";

const SECTION_LAYOUTS = Object.freeze([
  "side",
  "carousel",
  "tabs",
  "dropdown",
  "preview-hover",
  "grouped",
  "radial",
  "categories",
  "compact",
]);

/**
 * A card's section layout and its <yc-sections> options from its config:
 * one reading for every card, under the option names its editor stores
 * (the `keys` and `defaults` it gives renderSectionLayoutSettings,
 * section-layout-settings.js).
 *
 *   const { layout, options } = sectionLayoutFromConfig(config, keys, defaults, {
 *     dark,       // the theme is dark (border "auto")
 *     ...extra,   // more options (label, emptyLabel, contentStyles...)
 *   });
 */
export function sectionLayoutFromConfig(config, keys, defaults = {}, { dark = false, ...extra } = {}) {
  const cfg = config || {};
  const border = cfg[keys.border] || defaults.border || "none";
  // A switch: on unless switched off (default on), or only when switched on.
  const flag = (key, on) => (on ? cfg[key] !== false : cfg[key] === true);
  return {
    // A card may offer some layouts only (defaults.layouts).
    layout: (defaults.layouts || SECTION_LAYOUTS).includes(cfg[keys.layout]) ? cfg[keys.layout] : defaults.layout,
    options: {
      style: cfg[keys.style] || defaults.style || "subtle",
      bordered: border === "always" || (border === "auto" && dark),
      width: cfg[keys.width] || 100,
      zoom: cfg[keys.zoom] === "on",
      radius: cfg[keys.radius],
      buttonShape: cfg[keys.buttonShape] || "rounded",
      wrap: cfg[keys.wrap] === true,
      overlay: cfg[keys.overlay] === true,
      tabIcons: flag(keys.tabIcons, defaults.tabIcons === true),
      headers: flag(keys.headers, defaults.headers === true),
      ...extra,
    },
  };
}

// The half-wheel of the radial layout (viewBox units).
const WHEEL = { cx: 0, cy: 80, outer: 70, inner: 36 };

class YcSections extends LitElement {
  static properties = {
    layout: { type: String },
    sections: { attribute: false },
    options: { attribute: false },
    _open: { state: true },
    _expanded: { state: true },
    _zoomed: { state: true },
    _index: { state: true },
  };

  constructor() {
    super();
    this.layout = "side";
    this.sections = [];
    this.options = {};
    this._open = null;
    this._expanded = null;
    this._zoomed = null;
    this._index = 0;
    // The side row scrolls by dragging (after a 4 px dead zone, so a click
    // still opens a card), mouse or finger.
    this._drag = null;
    const start = (row, x) => {
      this._drag = { x, scroll: row.scrollLeft, moved: false };
      row.style.cursor = "grabbing";
    };
    const move = (row, x, event) => {
      const drag = this._drag;
      if (!drag) return;
      const dx = x - drag.x;
      if (!drag.moved && Math.abs(dx) < 4) return;
      drag.moved = true;
      event.preventDefault();
      row.scrollLeft = drag.scroll - dx * 1.2;
    };
    const end = (event) => {
      if (!this._drag) return;
      this._drag = null;
      event.currentTarget.style.cursor = "grab";
    };
    this._rowDrag = {
      mousedown: (event) => start(event.currentTarget, event.pageX),
      mousemove: (event) => move(event.currentTarget, event.pageX, event),
      end,
      touchstart: {
        handleEvent: (event) => {
          if (event.touches.length === 1) start(event.currentTarget, event.touches[0].pageX);
        },
        passive: true,
      },
      touchmove: {
        handleEvent: (event) => {
          if (event.touches.length === 1) move(event.currentTarget, event.touches[0].pageX, event);
        },
        passive: false,
      },
      touchend: { handleEvent: end, passive: true },
    };
  }

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    this.style.display = "contents";
  }

  // The open section: the picked one, else the first (also when the picked
  // one was hidden since).
  _openSection() {
    return (
      this.sections.find((section) => section.key === this._open) ||
      this.sections[0]
    );
  }

  _content(section) {
    if (section.empty)
      return html`<div class="ys-empty">${this.options.emptyLabel || "Empty"}</div>`;
    return typeof section.content === "function"
      ? section.content(this.layout)
      : section.content;
  }

  _action(section) {
    return section.action ? section.action(this.layout) : nothing;
  }

  // An action under the content (tabs, dropdown, preview-hover): on the
  // right (none when the section has none to show).
  _actionBelow(section) {
    const action = section.action?.(this.layout);
    return action && action !== nothing
      ? html`<div class="ys-action">${action}</div>`
      : nothing;
  }

  _mark(section) {
    return section.marked === undefined
      ? nothing
      : html`<span class="ys-mark${section.marked ? " visible" : ""}"></span>`;
  }

  _classes(base) {
    const { style, bordered } = this.options;
    return `${base}${style ? ` style-${style}` : ""}${bordered ? " ys-bordered" : ""}`;
  }

  render() {
    if (!this.sections.length) return nothing;
    const layout = SECTION_LAYOUTS.includes(this.layout) ? this.layout : "side";
    return this[`_${layout.replace("-", "_")}`]();
  }

  // ── side by side ─────────────────────────────────────────────────────
  _side() {
    const { width = 100, zoom = false, radius } = this.options;
    const zoomed = zoom && this.sections.some((s) => s.key === this._zoomed) ? this._zoomed : null;
    const open = (key) => {
      if (!zoom || this._zoomed === key) return;
      // The row's scroll position, restored when the zoom closes.
      this._scrollLeft = this.querySelector(".ys-side")?.scrollLeft || 0;
      this._zoomed = key;
    };
    const close = (event) => {
      event.stopPropagation();
      const scroll = this._scrollLeft || 0;
      this._zoomed = null;
      // After the cards' width transition (0.3 s).
      this.updateComplete.then(() =>
        setTimeout(() => {
          const row = this.querySelector(".ys-side");
          if (row) row.scrollLeft = scroll;
        }, 350),
      );
    };
    const drag = this._rowDrag;
    return html`<div
      class=${this._classes(`ys-side${zoomed ? " zoom-mode" : ""}`)}
      style="--ys-side-width:${width}%;--ys-card-radius:${radius ?? 16}px"
      @mousedown=${drag.mousedown}
      @mousemove=${drag.mousemove}
      @mouseup=${drag.end}
      @mouseleave=${drag.end}
      @touchstart=${drag.touchstart}
      @touchmove=${drag.touchmove}
      @touchend=${drag.touchend}
      @touchcancel=${drag.touchend}
    >
      ${this.sections.map(
        (section) => html`<div
          class="ys-side-card yc-stack yc-controls${zoomed === section.key ? " zoomed" : ""}"
          @click=${() => open(section.key)}
          style=${zoom && !zoomed ? "cursor:pointer" : ""}
        >
          ${zoomed === section.key
            ? html`<button class="ys-side-collapse" @click=${close}>← Show All</button>`
            : nothing}
          <div class="ys-card-top">
            <div class="ys-card-title">${section.title}${this._mark(section)}</div>
            ${this._action(section)}
          </div>
          ${this._content(section)}
        </div>`,
      )}
    </div>`;
  }

  // ── carousel ─────────────────────────────────────────────────────────
  _carousel() {
    const { buttonShape = "rounded", wrap = false, radius } = this.options;
    const count = this.sections.length;
    const index = Math.min(this._index, count - 1);
    return html`<div class=${this._classes("ys-carousel")}>
      ${renderCarousel({
        items: this.sections,
        currentIndex: index,
        buttonShape,
        showAsCard: true,
        wrapNavigation: wrap,
        roundedCards: radius,
        onNavigate: (direction) => {
          let next = index + direction;
          if (wrap) next = (next + count) % count;
          this._index = Math.max(0, Math.min(next, count - 1));
        },
        onSetIndex: (next) => (this._index = next),
        renderItem: (section) => html`
          <div class="ys-card-top">
            <div class="ys-card-title">${section.title}${this._mark(section)}</div>
            ${this._action(section)}
          </div>
          ${this._content(section)}
        `,
      })}
    </div>`;
  }

  // ── tabs ─────────────────────────────────────────────────────────────
  _tabs() {
    const open = this._openSection();
    return html`<div class=${this._classes("ys-tabs yc-stack yc-controls")}>
      ${tabBar({
        tabs: this.sections.map((section) => ({
          key: section.key,
          label: section.title,
          icon: this.options.tabIcons ? section.icon : undefined,
          extra: this._mark(section),
        })),
        active: open.key,
        label: this.options.label,
        onSelect: (key) => (this._open = key),
      })}
      <div class="ys-tab-content" data-section-id=${open.key}>
        ${this._content(open)}${this._actionBelow(open)}
      </div>
    </div>`;
  }

  // ── dropdown ─────────────────────────────────────────────────────────
  _dropdown() {
    const open = this._openSection();
    return html`<div class=${this._classes("ys-dropdown yc-stack yc-controls")}>
      <select
        class="ys-dropdown-select"
        aria-label=${this.options.label || nothing}
        @change=${(event) => (this._open = event.target.value)}
      >
        ${this.sections.map(
          (section) =>
            html`<option value=${section.key} ?selected=${section.key === open.key}>${section.title}</option>`,
        )}
      </select>
      <div class="ys-dropdown-content" data-section-id=${open.key}>
        ${this._content(open)}${this._actionBelow(open)}
      </div>
    </div>`;
  }

  // ── preview hover ────────────────────────────────────────────────────
  _preview_hover() {
    return html`<yc-preview-hover
      .sections=${this.sections.map((section) => ({
        key: section.key,
        title: section.title,
        content: section.empty
          ? null
          : html`${this._content(section)}${this._actionBelow(section)}`,
      }))}
      .contentStyles=${this.options.contentStyles}
      ?overlay=${this.options.overlay === true}
      ?bordered=${this.options.bordered === true}
    ></yc-preview-hover>`;
  }

  // ── grouped (accordion) ──────────────────────────────────────────────
  _grouped() {
    const expanded = this.sections.some((s) => s.key === this._expanded) ? this._expanded : null;
    const style = this.options.style ? ` style-${this.options.style}` : "";
    return html`<div class="ys-grouped yc-stack yc-controls${this.options.bordered ? " ys-bordered" : ""}">
      ${this.sections.map((section, index) => {
        const open = section.key === expanded;
        const state = open ? "expanded" : expanded ? "collapsed hidden" : "collapsed";
        return html`<div
          class="ys-grouped-section${style} ${state}"
          data-section-id=${section.key}
          style="z-index: ${open ? 100 : 10 - index};"
        >
          <div
            class="ys-grouped-header"
            @click=${() => (this._expanded = open ? null : section.key)}
          >
            <div class="ys-grouped-header-left">
              <span class="ys-grouped-icon">${section.icon}${this._mark(section)}</span>
              <div class="ys-grouped-title-area">
                <span class="ys-grouped-title">${section.title}</span>
                ${section.description
                  ? html`<span class="ys-grouped-description">${section.description}</span>`
                  : nothing}
              </div>
            </div>
            <div class="ys-grouped-header-right">${this._action(section)}</div>
          </div>
          <div class="ys-grouped-content" data-section=${section.key}>
            ${this._content(section)}
          </div>
        </div>`;
      })}
    </div>`;
  }

  // ── radial ───────────────────────────────────────────────────────────
  _radial() {
    const open = this._openSection();
    const { cx, cy, outer, inner } = WHEEL;
    const step = 180 / this.sections.length;
    const point = (radius, angle) => [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
    const rad = (degrees) => (degrees * Math.PI) / 180;
    const segments = this.sections.map((section, index) => {
      // From -90° (top) to 90° (bottom): the wheel's right half.
      const start = rad(-90 + index * step);
      const end = rad(-90 + (index + 1) * step);
      const [x1, y1] = point(inner, start);
      const [x2, y2] = point(outer, start);
      const [x3, y3] = point(outer, end);
      const [x4, y4] = point(inner, end);
      const [ix, iy] = point((inner + outer) / 2, (start + end) / 2);
      const active = section.key === open.key;
      return svg`<path
          class="ys-radial-segment${active ? " active-category" : ""}${section.marked ? " has-changes" : ""}"
          d="M ${x1} ${y1} L ${x2} ${y2} A ${outer} ${outer} 0 0 1 ${x3} ${y3} L ${x4} ${y4} A ${inner} ${inner} 0 0 0 ${x1} ${y1} Z"
          data-category=${section.key}
          data-section-id=${section.key}
          @click=${() => (this._open = section.key)}
        ><title>${section.title}</title></path>
        <text
          x=${ix}
          y=${iy}
          class="ys-radial-icon ${active ? "active-category" : ""}"
          text-anchor="middle"
          dominant-baseline="middle"
          pointer-events="none"
        >${section.icon}</text>`;
    });
    const separators = this.sections.slice(1).map((_, i) => {
      const angle = rad(-90 + (i + 1) * step);
      const [x1, y1] = point(inner, angle);
      const [x2, y2] = point(outer, angle);
      return svg`<line x1=${x1} y1=${y1} x2=${x2} y2=${y2} class="ys-radial-separator" pointer-events="none" />`;
    });
    const innerArc = `M ${cx} ${cy - inner} A ${inner} ${inner} 0 0 1 ${cx} ${cy + inner}`;
    const outerArc = `M ${cx} ${cy - outer} A ${outer} ${outer} 0 0 1 ${cx} ${cy + outer}`;
    return html`<div class=${this._classes("ys-radial")}>
      <div class="ys-radial-wheel-box">
        <svg class="ys-radial-wheel" viewBox="-5 0 80 160">
          ${segments}
          <path
            d="${innerArc} L ${cx} ${cy + inner} L ${cx} ${cy - inner} Z"
            class="ys-radial-center"
          />
          ${separators}
          <path d=${outerArc} class="ys-radial-outer" pointer-events="none" />
          ${svg`<text
            x=${inner / 2}
            y=${cy}
            class="ys-radial-center-icon"
            text-anchor="middle"
            dominant-baseline="middle"
          ><title>${open.title}</title>${open.icon}</text>`}
        </svg>
      </div>
      <div class="ys-radial-panel" data-section-id=${open.key}>
        <div class="ys-radial-header">
          <div class="ys-radial-title">${open.title}${this._mark(open)}</div>
          ${this._action(open)}
        </div>
        ${this._content(open)}
      </div>
    </div>`;
  }

  // ── categories ───────────────────────────────────────────────────────
  _categories() {
    const open = this._openSection();
    return html`<div class=${this._classes("ys-categories")}>
      <div class="ys-categories-column">
        ${this.sections.map(
          (section) => html`<div
            class="ys-categories-button ${section.key === open.key ? "active" : ""}"
            @click=${() => (this._open = section.key)}
            title=${section.title}
          >
            <span class="ys-categories-icon">${section.icon}</span>
            ${this._mark(section)}
          </div>`,
        )}
      </div>
      <div class="ys-categories-panel" data-section-id=${open.key}>
        <div class="ys-categories-header">
          <div class="ys-categories-title">${open.title}</div>
          ${this._action(open)}
        </div>
        ${this._content(open)}
      </div>
    </div>`;
  }

  // ── compact ──────────────────────────────────────────────────────────
  _compact() {
    const headers = this.options.headers !== false;
    return html`<div class=${this._classes(`ys-compact${headers ? "" : " ys-plain"}`)}>
      ${this.sections.map(
        (section) => html`<div class="ys-compact-section" data-section-id=${section.key}>
          ${headers
            ? html`<div class="ys-compact-header">
                <span class="ys-compact-icon">${section.icon}</span>
                <span class="ys-compact-title">${section.title}${this._mark(section)}</span>
                ${this._action(section)}
              </div>`
            : nothing}
          ${this._content(section)}
        </div>`,
      )}
    </div>`;
  }
}

defineOnce("yc-sections", YcSections);

// The layouts' CSS (section-layout-styles.js), from here as before.
export { sectionLayoutStyles } from "./section-layout-styles.js";
