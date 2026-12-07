import type { CSSProperties, ReactElement } from "react";
import type { Deck, ImageElement, ShapeElement, SlideElement, TextElement } from "../model/schema";
import type { Theme } from "../model/themes";
import { assetUrl } from "./assets";
import { resolveFill, resolveFont, resolveTextColor } from "./resolve";

export function boxStyle(el: SlideElement): CSSProperties {
  return {
    position: "absolute",
    left: el.x,
    top: el.y,
    width: el.w,
    height: el.h,
    transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
  };
}

const justify = { top: "flex-start", middle: "center", bottom: "flex-end" } as const;

export function textCss(el: TextElement, theme: Theme): CSSProperties {
  const st = el.style;
  return {
    fontFamily: resolveFont(el, theme),
    fontSize: st.fontSize,
    color: resolveTextColor(el, theme),
    fontWeight: st.bold ? 700 : 400,
    fontStyle: st.italic ? "italic" : "normal",
    textDecoration: st.underline ? "underline" : "none",
    textAlign: st.align,
    lineHeight: st.lineHeight,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  };
}

function TextView({ el, theme }: { el: TextElement; theme: Theme }) {
  return (
    <div
      data-el={el.id}
      style={{ ...boxStyle(el), display: "flex", flexDirection: "column", justifyContent: justify[el.style.valign] }}
    >
      <div style={textCss(el, theme)}>{el.text}</div>
    </div>
  );
}

function ImageView({ el, deck, placeholder }: { el: ImageElement; deck: Deck; placeholder: boolean }) {
  const url = assetUrl(deck.assets[el.assetId]);
  if (!url) {
    if (!placeholder) return null;
    return (
      <div
        data-el={el.id}
        style={{
          ...boxStyle(el),
          border: "6px dashed rgba(128,128,128,0.6)",
          borderRadius: 24,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "rgba(128,128,128,0.9)",
          fontSize: 44,
          fontFamily: "system-ui, sans-serif",
          boxSizing: "border-box",
        }}
      >
        Double-click or drop an image
      </div>
    );
  }
  return (
    <img
      data-el={el.id}
      src={url}
      alt=""
      draggable={false}
      style={{ ...boxStyle(el), objectFit: el.fit, opacity: el.opacity, display: "block" }}
    />
  );
}

function ShapeView({ el, theme }: { el: ShapeElement; theme: Theme }) {
  const fill = resolveFill(el, theme);
  const sw = el.strokeWidth;
  const stroke = sw > 0 ? el.stroke : "none";
  const { w, h } = el;
  let shape: ReactElement;
  switch (el.shape) {
    case "rect":
      shape = <rect x={sw / 2} y={sw / 2} width={Math.max(w - sw, 0)} height={Math.max(h - sw, 0)} fill={fill} stroke={stroke} strokeWidth={sw} />;
      break;
    case "roundRect": {
      const r = Math.min(w, h) * 0.15;
      shape = <rect x={sw / 2} y={sw / 2} width={Math.max(w - sw, 0)} height={Math.max(h - sw, 0)} rx={r} ry={r} fill={fill} stroke={stroke} strokeWidth={sw} />;
      break;
    }
    case "ellipse":
      shape = <ellipse cx={w / 2} cy={h / 2} rx={Math.max(w / 2 - sw / 2, 0)} ry={Math.max(h / 2 - sw / 2, 0)} fill={fill} stroke={stroke} strokeWidth={sw} />;
      break;
    case "triangle":
      shape = <polygon points={`${w / 2},${sw} ${w - sw},${h - sw / 2} ${sw},${h - sw / 2}`} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />;
      break;
    case "line":
      shape = <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke={el.stroke} strokeWidth={Math.max(sw, 1)} strokeLinecap="round" />;
      break;
    case "arrow": {
      const head = Math.min(Math.max(sw * 3, 16), w / 2);
      shape = (
        <g stroke={el.stroke} strokeWidth={Math.max(sw, 1)} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <line x1={0} y1={h / 2} x2={w - sw / 2} y2={h / 2} />
          <polyline points={`${w - head},${h / 2 - head} ${w - sw / 2},${h / 2} ${w - head},${h / 2 + head}`} />
        </g>
      );
      break;
    }
  }
  return (
    <svg data-el={el.id} style={{ ...boxStyle(el), overflow: "visible" }} width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      {shape}
    </svg>
  );
}

export function ElementView({ el, deck, theme, placeholders }: { el: SlideElement; deck: Deck; theme: Theme; placeholders: boolean }) {
  switch (el.type) {
    case "text":
      return <TextView el={el} theme={theme} />;
    case "image":
      return <ImageView el={el} deck={deck} placeholder={placeholders} />;
    case "shape":
      return <ShapeView el={el} theme={theme} />;
  }
}
