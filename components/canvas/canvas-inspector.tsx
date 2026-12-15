"use client"

import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, ArrowDownToLine, ArrowUpToLine, Bold, Copy, ExternalLink, Eye, EyeOff, Italic,
  Lock, MessageSquare, Trash2, Underline, Unlock,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { nearestWeight } from "@/lib/canvas/fonts"
import { FontPicker, useFontWeights } from "./font-picker"
import { fontFamilyOf } from "./font-faces"
import { type CanvasElementData, TYPE_LABEL, num, str } from "./types"

const SWATCHES = ["#fef08a", "#fecaca", "#bbf7d0", "#bfdbfe", "#e9d5ff", "#fed7aa", "#ffffff", "#0f172a"]
const WEIGHT_NAMES: Record<number, string> = { 100: "Thin", 200: "Extra light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold", 900: "Black" }

function ColorField({
  id, label, value, onChange, disabled, allowNone = false, swatches = SWATCHES,
}: { id: string; label: string; value: string; onChange: (hex: string) => void; disabled: boolean; allowNone?: boolean; swatches?: string[] }) {
  const valid = /^#[0-9a-fA-F]{6}$/.test(value) || (allowNone && value === "")
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000"}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="h-10 w-11 cursor-pointer rounded-md border border-border bg-transparent p-1 disabled:cursor-not-allowed"
        />
        <Input id={id} value={value} placeholder={allowNone ? "None" : undefined} onChange={(e) => onChange(e.target.value.trim())} maxLength={7} disabled={disabled} className="h-10 font-mono uppercase" aria-invalid={!valid} />
        {allowNone && (
          <Button type="button" size="sm" variant={value === "" ? "default" : "outline"} onClick={() => onChange("")} disabled={disabled} className="h-10 shrink-0" aria-pressed={value === ""}>None</Button>
        )}
      </div>
      {!valid && <p className="text-xs text-destructive">Use a hex colour like #1A2B3C{allowNone ? ", or None" : ""}.</p>}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${label} presets`}>
        {swatches.map((s) => (
          <button key={s} type="button" onClick={() => onChange(s)} disabled={disabled} className="size-6 rounded-full border border-black/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ backgroundColor: s }} aria-label={`Use ${s}`} />
        ))}
      </div>
    </div>
  )
}

/** Font picker used across the inspector (built-ins + all Google fonts). */
export function FontSelect({ id, value, onChange, disabled }: { id: string; value: string; onChange: (font: string, weights: number[]) => void; disabled?: boolean }) {
  return <FontPicker id={id} value={value} onChange={onChange} disabled={disabled} />
}

/** A number box that clamps on change and accepts decimals when asked. */
function NumberField({ id, label, value, min, max, step = 1, onChange, disabled, suffix }: { id: string; label: string; value: number; min: number; max: number; step?: number; onChange: (n: number) => void; disabled: boolean; suffix?: string }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}{suffix ? <span className="text-muted-foreground"> ({suffix})</span> : null}</Label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? Math.round(value * 100) / 100 : ""}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (e.target.value !== "" && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, step < 1 ? n : Math.round(n))))
        }}
        disabled={disabled}
        className="h-9"
      />
    </div>
  )
}

function Toggle({ pressed, onClick, label, disabled, children }: { pressed: boolean; onClick: () => void; label: string; disabled: boolean; children: React.ReactNode }) {
  return (
    <Button type="button" size="icon-sm" variant={pressed ? "default" : "outline"} onClick={onClick} aria-pressed={pressed} aria-label={label} title={label} disabled={disabled}>
      {children}
    </Button>
  )
}

/** Font, weight, size, spacing and alignment for text-bearing elements. */
function TypographyFields({ element, onChange, disabled, defaults }: { element: CanvasElementData; onChange: (p: Record<string, unknown>) => void; disabled: boolean; defaults: { fontSize: number; fontWeight: number; lineHeight: number; maxSize: number; minSize: number } }) {
  const d = element.data
  const id = (f: string) => `inspector-${element.id}-${f}`
  const font = str(d.fontFamily, "inter")
  const weights = useFontWeights(font)
  const weight = typeof d.fontWeight === "number" ? d.fontWeight : d.bold === true ? 700 : defaults.fontWeight
  const align = str(d.align, "left")
  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-3">
      <legend className="px-1 text-xs font-semibold">Typography</legend>
      <div className="space-y-1">
        <Label htmlFor={id("font")} className="text-xs">Font</Label>
<FontPicker
          id={id("font")}
          value={font}
          // Keep the weight if the new font has it; otherwise the nearest one it ships.
          onChange={(fontFamily, ws) => onChange({ fontFamily, fontWeight: nearestWeight(ws, weight), bold: false })}
          disabled={disabled}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={id("weight")} className="text-xs">Weight</Label>
          <Select value={String(weights.includes(weight) ? weight : weights[0])} onValueChange={(v) => onChange({ fontWeight: Number(v), bold: false })} disabled={disabled || weights.length < 2}>
            <SelectTrigger id={id("weight")} className="h-9"><SelectValue /></SelectTrigger>
            <SelectContent>{weights.map((w) => <SelectItem key={w} value={String(w)}>{WEIGHT_NAMES[w]}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <NumberField id={id("size")} label="Size" suffix="px" value={num(d.fontSize, defaults.fontSize)} min={defaults.minSize} max={defaults.maxSize} onChange={(fontSize) => onChange({ fontSize })} disabled={disabled} />
        <NumberField id={id("line")} label="Line height" value={num(d.lineHeight, defaults.lineHeight)} min={0.8} max={3} step={0.05} onChange={(lineHeight) => onChange({ lineHeight })} disabled={disabled} />
        <NumberField id={id("spacing")} label="Letter spacing" suffix="px" value={num(d.letterSpacing, 0)} min={-5} max={40} step={0.5} onChange={(letterSpacing) => onChange({ letterSpacing })} disabled={disabled} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Toggle pressed={weight >= 700} label="Bold" disabled={disabled || !weights.some((w) => w >= 700)} onClick={() => onChange({ fontWeight: weight >= 700 ? (weights.includes(400) ? 400 : weights[0]) : weights.find((w) => w >= 700) ?? weight, bold: false })}><Bold className="size-4" aria-hidden="true" /></Toggle>
        <Toggle pressed={d.italic === true} label="Italic" disabled={disabled} onClick={() => onChange({ italic: d.italic !== true })}><Italic className="size-4" aria-hidden="true" /></Toggle>
        <Toggle pressed={d.underline === true} label="Underline" disabled={disabled} onClick={() => onChange({ underline: d.underline !== true })}><Underline className="size-4" aria-hidden="true" /></Toggle>
        <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
        {([["left", AlignLeft], ["center", AlignCenter], ["right", AlignRight], ["justify", AlignJustify]] as const).map(([a, Icon]) => (
          <Toggle key={a} pressed={align === a} label={`Align ${a}`} disabled={disabled} onClick={() => onChange({ align: a })}><Icon className="size-4" aria-hidden="true" /></Toggle>
        ))}
      </div>
      <div className="space-y-1">
        <Label htmlFor={id("case")} className="text-xs">Case</Label>
        <Select value={str(d.textTransform, "none")} onValueChange={(textTransform) => onChange({ textTransform })} disabled={disabled}>
          <SelectTrigger id={id("case")} className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">As typed</SelectItem>
            <SelectItem value="uppercase">UPPERCASE</SelectItem>
            <SelectItem value="lowercase">lowercase</SelectItem>
            <SelectItem value="capitalize">Capitalise Each Word</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <ColorField id={id("color")} label="Text colour" value={str(d.color, "#0f172a")} onChange={(color) => onChange({ color })} disabled={disabled} />
      <ColorField id={id("background")} label="Highlight" value={str(d.background)} onChange={(background) => onChange({ background })} disabled={disabled} allowNone />
    </fieldset>
  )
}

/**
 * The selected item's settings. Geometry (position, size) is applied by the editor through
 * `onGeometry`; everything else is element data saved through `onChange`.
 */
export function CanvasInspector({
  element,
  canEdit,
  onChange,
  onGeometry,
  onFront,
  onBack,
  onDuplicate,
  onDelete,
  onComment,
  sectionTextCount = 0,
  onApplySectionFont,
}: {
  element: CanvasElementData
  canEdit: boolean
  onChange: (patch: Record<string, unknown>) => void
  onGeometry: (patch: Partial<Pick<CanvasElementData, "x" | "y" | "width" | "height">>) => void
  onFront: () => void
  onBack: () => void
  onDuplicate: () => void
  onDelete: () => void
  onComment: () => void
  /** For a section: how many text items sit inside it, and how to give them its font. */
  sectionTextCount?: number
  onApplySectionFont?: (font: string, weights: number[]) => void
}) {
  const d = element.data
  const id = (field: string) => `inspector-${element.id}-${field}`
  const locked = d.locked === true
  const disabled = !canEdit
  const geomDisabled = disabled || locked
  const sectionWeights = useFontWeights(element.type === "SECTION" ? str(d.fontFamily, "inter") : "inter")

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{TYPE_LABEL[element.type]}</h3>
        {element.createdBy && <p className="text-xs text-muted-foreground">Added by {element.createdBy.name}</p>}
      </div>

      <div className="space-y-1">
        <Label htmlFor={id("name")} className="text-xs">Layer name</Label>
        <Input id={id("name")} value={str(d.name)} placeholder="Named from its content" onChange={(e) => onChange({ name: e.target.value })} maxLength={80} disabled={disabled} className="h-9" />
      </div>

      {(element.type === "TEXT" || element.type === "NOTE" || element.type === "HEADING") && (
        <div className="space-y-1.5">
          <Label htmlFor={id("text")}>Text</Label>
          <Textarea id={id("text")} value={str(d.text)} onChange={(e) => onChange({ text: e.target.value })} maxLength={element.type === "NOTE" ? 2000 : element.type === "HEADING" ? 300 : 5000} rows={element.type === "HEADING" ? 2 : 5} disabled={disabled} />
        </div>
      )}

      {element.type === "TEXT" && <TypographyFields element={element} onChange={onChange} disabled={disabled} defaults={{ fontSize: 16, fontWeight: 400, lineHeight: 1.35, minSize: 8, maxSize: 400 }} />}
      {element.type === "HEADING" && <TypographyFields element={element} onChange={onChange} disabled={disabled} defaults={{ fontSize: 32, fontWeight: 700, lineHeight: 1.15, minSize: 12, maxSize: 400 }} />}

      {element.type === "NOTE" && (
        <>
          <ColorField id={id("color")} label="Note colour" value={str(d.color, "#fef08a")} onChange={(color) => onChange({ color })} disabled={disabled} />
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor={id("font")} className="text-xs">Font</Label>
<FontPicker id={id("font")} value={str(d.fontFamily, "inter")} onChange={(fontFamily) => onChange({ fontFamily })} disabled={disabled} />
            </div>
            <NumberField id={id("size")} label="Size" value={num(d.fontSize, 15)} min={10} max={72} onChange={(fontSize) => onChange({ fontSize })} disabled={disabled} />
          </div>
        </>
      )}

      {element.type === "SHAPE" && (
        <fieldset className="space-y-3 rounded-lg border border-border p-3">
          <legend className="px-1 text-xs font-semibold">Shape</legend>
          <div className="space-y-1">
            <Label htmlFor={id("shape")} className="text-xs">Type</Label>
            <Select value={str(d.shape, "rect")} onValueChange={(shape) => onChange({ shape })} disabled={disabled}>
              <SelectTrigger id={id("shape")} className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[["rect", "Rectangle"], ["ellipse", "Circle / ellipse"], ["triangle", "Triangle"], ["polygon", "Polygon"], ["star", "Star"], ["line", "Line"], ["arrow", "Arrow"]].map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {!["line", "arrow"].includes(str(d.shape, "rect")) && (
            <ColorField id={id("fill")} label="Fill" value={str(d.fill)} onChange={(fill) => onChange({ fill })} disabled={disabled} allowNone swatches={["#6366f1", "#f97316", "#10b981", "#ef4444", "#facc15", "#0f172a", "#ffffff", "#e2e8f0"]} />
          )}
          <ColorField id={id("stroke")} label={["line", "arrow"].includes(str(d.shape)) ? "Colour" : "Outline"} value={str(d.stroke)} onChange={(stroke) => onChange({ stroke })} disabled={disabled} allowNone swatches={["#0f172a", "#ffffff", "#6366f1", "#ef4444"]} />
          <div className="grid grid-cols-2 gap-2">
            <NumberField id={id("strokeWidth")} label={["line", "arrow"].includes(str(d.shape)) ? "Thickness" : "Outline width"} value={num(d.strokeWidth, 0)} min={0} max={80} onChange={(strokeWidth) => onChange({ strokeWidth })} disabled={disabled} />
            {str(d.shape, "rect") === "rect" && <NumberField id={id("radius")} label="Corner radius" value={num(d.cornerRadius, 0)} min={0} max={2000} onChange={(cornerRadius) => onChange({ cornerRadius })} disabled={disabled} />}
            {["star", "polygon"].includes(str(d.shape)) && <NumberField id={id("points")} label={str(d.shape) === "star" ? "Points" : "Sides"} value={num(d.points, 5)} min={3} max={24} onChange={(points) => onChange({ points })} disabled={disabled} />}
          </div>
        </fieldset>
      )}

      {element.type === "SECTION" && (
        <>
          <div className="space-y-1.5">
            <Label htmlFor={id("title")}>Section title</Label>
            <Input id={id("title")} value={str(d.title)} onChange={(e) => onChange({ title: e.target.value })} maxLength={120} disabled={disabled} className="min-h-10" />
          </div>
          <ColorField id={id("color")} label="Section colour" value={str(d.color, "#e2e8f0")} onChange={(color) => onChange({ color })} disabled={disabled} />
          <fieldset className="space-y-2 rounded-lg border border-border p-3">
            <legend className="px-1 text-xs font-semibold">Section font</legend>
            <FontSelect id={id("font")} value={str(d.fontFamily, "inter")} onChange={(fontFamily) => onChange({ fontFamily })} disabled={disabled} />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full"
              disabled={disabled || sectionTextCount === 0 || !onApplySectionFont}
              onClick={() => onApplySectionFont?.(str(d.fontFamily, "inter"), sectionWeights)}
            >
              {sectionTextCount === 0 ? "No text inside this section yet" : `Apply to ${sectionTextCount} text item${sectionTextCount === 1 ? "" : "s"} inside`}
            </Button>
            <p className="text-xs text-muted-foreground">The title uses this font. Applying it changes the font of every heading, text and note inside the section — one undo puts them back.</p>
          </fieldset>
          <p className="text-xs text-muted-foreground">Moving a section moves everything inside it.</p>
        </>
      )}

      {element.type === "COLOR" && (
        <>
          <ColorField id={id("hex")} label="Colour" value={str(d.hex, "#6366f1")} onChange={(hex) => onChange({ hex })} disabled={disabled} />
          <div className="space-y-1.5">
            <Label htmlFor={id("label")}>Name</Label>
            <Input id={id("label")} value={str(d.label)} onChange={(e) => onChange({ label: e.target.value })} maxLength={80} placeholder="e.g. Primary orange" disabled={disabled} className="min-h-10" />
          </div>
        </>
      )}

      {element.type === "LINK" && (
        <>
          <div className="space-y-1.5">
            <Label htmlFor={id("url")}>Link</Label>
            <Input id={id("url")} type="url" value={str(d.url)} onChange={(e) => onChange({ url: e.target.value })} maxLength={2000} disabled={disabled} className="min-h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={id("title")}>Title</Label>
            <Input id={id("title")} value={str(d.title)} onChange={(e) => onChange({ title: e.target.value })} maxLength={200} disabled={disabled} className="min-h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={id("description")}>Why it is here</Label>
            <Textarea id={id("description")} value={str(d.description)} onChange={(e) => onChange({ description: e.target.value })} maxLength={500} rows={3} disabled={disabled} />
          </div>
          {/^https?:\/\//i.test(str(d.url)) && (
            <a href={str(d.url)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 text-sm text-primary underline-offset-2 hover:underline">
              <ExternalLink className="size-3.5" aria-hidden="true" /> Open link
            </a>
          )}
        </>
      )}

      {element.type === "IMAGE" && (
        <>
          <div className="space-y-1.5">
            <Label htmlFor={id("alt")}>Description (for screen readers)</Label>
            <Input id={id("alt")} value={str(d.alt)} onChange={(e) => onChange({ alt: e.target.value })} maxLength={300} disabled={disabled} className="min-h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={id("caption")}>Caption</Label>
            <Input id={id("caption")} value={str(d.caption)} onChange={(e) => onChange({ caption: e.target.value })} maxLength={300} disabled={disabled} className="min-h-10" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor={id("fit")} className="text-xs">Fit</Label>
              <Select value={str(d.fit, "cover")} onValueChange={(fit) => onChange({ fit })} disabled={disabled}>
                <SelectTrigger id={id("fit")} className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cover">Fill frame (crop)</SelectItem>
                  <SelectItem value="contain">Fit inside</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <NumberField id={id("radius")} label="Corner radius" value={num(d.radius, 8)} min={0} max={2000} onChange={(radius) => onChange({ radius })} disabled={disabled} />
          </div>
        </>
      )}

      <fieldset className="space-y-3 rounded-lg border border-border p-3">
        <legend className="px-1 text-xs font-semibold">Position & appearance</legend>
        <div className="grid grid-cols-2 gap-2">
          <NumberField id={id("x")} label="X" value={element.x} min={-20000} max={20000} onChange={(x) => onGeometry({ x })} disabled={geomDisabled} />
          <NumberField id={id("y")} label="Y" value={element.y} min={-20000} max={20000} onChange={(y) => onGeometry({ y })} disabled={geomDisabled} />
          <NumberField id={id("w")} label="Width" value={element.width} min={24} max={4000} onChange={(width) => onGeometry({ width })} disabled={geomDisabled} />
          <NumberField id={id("h")} label="Height" value={element.height} min={24} max={4000} onChange={(height) => onGeometry({ height })} disabled={geomDisabled} />
          <NumberField id={id("rotation")} label="Rotation" suffix="°" value={num(d.rotation, 0)} min={-360} max={360} onChange={(rotation) => onChange({ rotation })} disabled={geomDisabled} />
          <div className="space-y-1">
            <Label htmlFor={id("opacity")} className="text-xs">Opacity <span className="text-muted-foreground">({Math.round(num(d.opacity, 1) * 100)}%)</span></Label>
            <input id={id("opacity")} type="range" min={0} max={100} value={Math.round(num(d.opacity, 1) * 100)} onChange={(e) => onChange({ opacity: Number(e.target.value) / 100 })} disabled={disabled} className="h-9 w-full accent-primary" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant={locked ? "default" : "outline"} aria-pressed={locked} onClick={() => onChange({ locked: !locked })} disabled={disabled} className="gap-1.5">
            {locked ? <Lock className="size-3.5" aria-hidden="true" /> : <Unlock className="size-3.5" aria-hidden="true" />} {locked ? "Locked" : "Lock"}
          </Button>
          <Button type="button" size="sm" variant={d.hidden === true ? "default" : "outline"} aria-pressed={d.hidden === true} onClick={() => onChange({ hidden: d.hidden !== true })} disabled={disabled} className="gap-1.5">
            {d.hidden === true ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />} {d.hidden === true ? "Hidden" : "Hide"}
          </Button>
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-2 border-t border-border pt-3">
        <Button type="button" size="sm" variant="outline" onClick={onComment} className="min-h-9 gap-1.5">
          <MessageSquare className="size-3.5" aria-hidden="true" /> Comment
        </Button>
        {canEdit && (
          <>
            <Button type="button" size="sm" variant="outline" onClick={onFront} className="min-h-9 gap-1.5"><ArrowUpToLine className="size-3.5" aria-hidden="true" /> To front</Button>
            <Button type="button" size="sm" variant="outline" onClick={onBack} className="min-h-9 gap-1.5"><ArrowDownToLine className="size-3.5" aria-hidden="true" /> To back</Button>
            <Button type="button" size="sm" variant="outline" onClick={onDuplicate} className="min-h-9 gap-1.5"><Copy className="size-3.5" aria-hidden="true" /> Duplicate</Button>
            <Button type="button" size="sm" variant="outline" onClick={onDelete} className="min-h-9 gap-1.5 text-destructive hover:text-destructive"><Trash2 className="size-3.5" aria-hidden="true" /> Delete</Button>
          </>
        )}
      </div>
      {canEdit && (
        <p className="text-xs text-muted-foreground">
          Shortcuts: arrows move (Shift ×10) · Delete removes · Ctrl+D duplicates · Ctrl+Z / Ctrl+Shift+Z undo / redo.
        </p>
      )}
    </div>
  )
}
