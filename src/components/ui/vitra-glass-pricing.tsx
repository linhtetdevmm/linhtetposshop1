/**
 * Vitra — Glass Pricing Section
 * Adapted for Lin Pos System with TypeScript, Tailwind CSS v4, and motion/react.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { ArrowRight, Check } from 'lucide-react';

/** Local static backdrop asset served from /public/assets/vitra_glass_backdrop.jpg */
export const IMAGES = {
  backdrop: '/assets/vitra_glass_backdrop.jpg',
};

export type VitraPlan = {
  id: string;
  name: string;
  /** Optional short subtitle shown under the plan name */
  description?: string;
  /** Optional duration/bonus badge shown next to the price */
  badge?: string;
  /** Optional per-plan suffix overriding perMonthLabel */
  periodLabel?: string;
  /** Price per month, billed monthly. 0 = free. */
  monthly: number;
  /** Price per month, billed yearly. */
  yearly: number;
  features: string[];
  popular?: boolean;
};

export type VitraBilling = 'monthly' | 'yearly';

export type VitraPricingProps = {
  plans?: VitraPlan[];
  /** Backdrop photo the glass bends. */
  image?: string;
  defaultYearly?: boolean;
  defaultSelected?: string;
  /** Controlled billing mode (optional). */
  billing?: VitraBilling;
  /** Controlled selected plan id (optional). */
  selectedId?: string | null;
  /** Show or hide the Monthly/Yearly switch (hide for fixed-duration promotional packages). */
  showBillingToggle?: boolean;
  currency?: string;
  /** Render currency before ('prefix') or after ('suffix') the number. */
  currencyPosition?: 'prefix' | 'suffix';
  ctaLabel?: string;
  popularLabel?: string;
  selectedLabel?: string;
  monthlyLabel?: string;
  yearlyLabel?: string;
  saveBadgeLabel?: string;
  perMonthLabel?: string;
  /** Max card tilt in degrees on hover. 0 turns it off. */
  tilt?: number;
  /** Ripple the photo through the glass (Chromium); other browsers frost it. */
  water?: boolean;
  onSelect?: (plan: VitraPlan, billing: VitraBilling) => void;
  onBillingChange?: (billing: VitraBilling) => void;
  className?: string;
};

export const DEFAULT_PLANS: VitraPlan[] = [
  {
    id: 'free',
    name: 'Free Plan',
    monthly: 0,
    yearly: 0,
    features: [
      'Send up to 2 transfers per month',
      'Basic transaction history',
      'Email support',
      'Limited currency support (USD, EUR, GBP)',
      'Basic security features',
    ],
  },
  {
    id: 'standard',
    name: 'Standard Plan',
    monthly: 9.99,
    yearly: 7.99,
    popular: true,
    features: [
      'Unlimited transfers',
      'Transaction history with export options',
      'Priority email support',
      'Expanded currency support',
      'Advanced security features',
    ],
  },
  {
    id: 'pro',
    name: 'Pro Plan',
    monthly: 19.99,
    yearly: 15.99,
    features: [
      'Unlimited transfers with priority processing',
      'Comprehensive transaction analytics',
      '24/7 priority support',
      'Full currency support',
      'Enhanced security features',
    ],
  },
];

const EASE = [0.16, 1, 0.3, 1] as const;
const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

function useFinePointer() {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    setFine(mq.matches);
    const on = () => setFine(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return fine;
}

/* ───────────────────────── price odometer ───────────────────────── */

function Odometer({
  value,
  currency,
  currencyPosition = 'prefix',
  integerFormatting = false,
}: {
  value: number;
  currency: string;
  currencyPosition?: 'prefix' | 'suffix';
  integerFormatting?: boolean;
}) {
  const formatted = integerFormatting
    ? Math.round(value).toLocaleString('en-US')
    : Number.isInteger(value) && value >= 100
    ? Math.round(value).toLocaleString('en-US')
    : value.toFixed(2);

  const chars = formatted.split('');
  const prev = useRef(value);
  const dir = value === prev.current ? 0 : value > prev.current ? 1 : -1;
  useEffect(() => {
    prev.current = value;
  }, [value]);

  return (
    <span className="vt-price tabular-nums" aria-label={`${currency} ${formatted}`}>
      {currencyPosition === 'prefix' && <span className="vt-cur">{currency}</span>}
      <span className="vt-odo" aria-hidden="true">
        {chars.map((ch, i) => {
          const d = Number(ch);
          if (Number.isNaN(d) || ch === '.' || ch === ',') {
            return (
              <span key={`sep-${chars.length - i}`} className="vt-odo-sep">
                {ch}
              </span>
            );
          }
          const offset = dir === -1 ? d * 10 : d * 10;
          return (
            <span key={`pos-${chars.length - i}`} className="vt-odo-col">
              <span
                className="vt-odo-strip"
                style={{
                  transform: `translate3d(0, -${offset}%, 0)`,
                }}
              >
                {DIGITS.map((digit) => (
                  <span key={digit} className="vt-odo-digit">
                    {digit}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
      {currencyPosition === 'suffix' && <span className="vt-cur vt-cur-suffix">{currency}</span>}
    </span>
  );
}

/* ───────────────────────── card ───────────────────────── */

function Card({
  plan,
  index,
  yearly,
  currency,
  currencyPosition,
  ctaLabel,
  popularLabel,
  selectedLabel,
  perMonthLabel,
  selected,
  water,
  tilt,
  onSelect,
}: {
  plan: VitraPlan;
  index: number;
  yearly: boolean;
  currency: string;
  currencyPosition: 'prefix' | 'suffix';
  ctaLabel: string;
  popularLabel: string;
  selectedLabel: string;
  perMonthLabel: string;
  selected: boolean;
  water: boolean;
  tilt: number;
  onSelect: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const fine = useFinePointer();
  const reduced = useReducedMotion() ?? false;
  const [hovered, setHovered] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'working' | 'done'>('idle');
  const [ripple, setRipple] = useState<{ x: number; y: number; k: number } | null>(null);
  const timers = useRef<number[]>([]);

  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 180, damping: 20, mass: 0.5 });
  const sry = useSpring(ry, { stiffness: 180, damping: 20, mass: 0.5 });

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const price = yearly ? plan.yearly : plan.monthly;
  const pop = !!plan.popular;
  const done = selected || phase === 'done';

  const onMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const el = ref.current;
      if (!el || !fine || reduced) return;
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      el.style.setProperty('--mx', `${px * 100}%`);
      el.style.setProperty('--my', `${py * 100}%`);
      if (tilt > 0) {
        rx.set((0.5 - py) * tilt);
        ry.set((px - 0.5) * tilt);
      }
    },
    [fine, reduced, rx, ry, tilt]
  );

  const onLeave = useCallback(() => {
    setHovered(false);
    rx.set(0);
    ry.set(0);
  }, [rx, ry]);

  const onClickCta = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setRipple({ x: e.clientX - r.left, y: e.clientY - r.top, k: Date.now() });
    timers.current.forEach(clearTimeout);
    if (reduced) {
      onSelect();
      return;
    }
    setPhase('working');
    timers.current = [
      window.setTimeout(() => {
        setPhase('done');
        onSelect();
      }, 280),
      window.setTimeout(() => setPhase('idle'), 1400),
    ];
  };

  return (
    <motion.div
      className="vt-card-wrap"
      initial={reduced ? undefined : { opacity: 0, y: 20, scale: 0.985 }}
      animate={reduced ? undefined : { opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.55, delay: 0.08 + index * 0.09, ease: EASE }}
      style={{ perspective: 1100 }}
    >
      <div className={pop && !reduced ? 'vt-lift' : 'vt-slot'}>
        <motion.article
          ref={ref}
          className={[
            'vt-card',
            pop && 'vt-card-pop',
            hovered && 'vt-card-hover',
            selected && 'vt-card-picked',
            water && 'vt-card-water',
            reduced && 'vt-card-still',
          ]
            .filter(Boolean)
            .join(' ')}
          onPointerEnter={() => setHovered(true)}
          onPointerMove={onMove}
          onPointerLeave={onLeave}
          style={
            tilt > 0 && fine && !reduced
              ? { rotateX: srx, rotateY: sry, transformStyle: 'preserve-3d' }
              : undefined
          }
        >
          <span className="vt-rim" aria-hidden="true" />
          <span className="vt-sheen" aria-hidden="true" />
          {fine && !reduced && <span className="vt-glare" aria-hidden="true" />}
          {pop && !reduced && <span className="vt-sweep" aria-hidden="true" />}
          {pop && (
            <span className="vt-pop" aria-label={popularLabel}>
              {popularLabel}
            </span>
          )}

          <header className="vt-head">
            <div className="vt-amount">
              <Odometer
                value={price}
                currency={currency}
                currencyPosition={currencyPosition}
              />
              {(plan.periodLabel || (price > 0 && perMonthLabel)) && (
                <span className="vt-per">{plan.periodLabel ?? perMonthLabel}</span>
              )}
            </div>
            <h3 className="vt-name">{plan.name}</h3>
            {plan.badge && (
              <div className="vt-bonus-pill">{plan.badge}</div>
            )}
            {plan.description && <p className="vt-desc">{plan.description}</p>}
          </header>

          <hr className="vt-rule" />

          <ul className="vt-feats">
            {plan.features.map((f, fi) => (
              <li
                key={`${plan.id}-feat-${fi}`}
                className={reduced ? 'vt-feat vt-still' : 'vt-feat'}
                style={
                  reduced
                    ? undefined
                    : ({ '--d': `${0.2 + index * 0.08 + fi * 0.045}s` } as CSSProperties)
                }
              >
                <span className="vt-feat-ic" aria-hidden="true">
                  <Check strokeWidth={2.5} />
                </span>
                <span>{f}</span>
              </li>
            ))}
          </ul>

          <button
            type="button"
            className={['vt-cta', pop && 'vt-cta-pop', done && 'vt-cta-done']
              .filter(Boolean)
              .join(' ')}
            onClick={onClickCta}
            aria-pressed={selected}
          >
            <span className="vt-cta-body">
              <span className="vt-cta-fill" aria-hidden="true" />
              <span className="vt-cta-shine" aria-hidden="true" />
              {ripple && !reduced && (
                <span
                  key={ripple.k}
                  className="vt-ripple"
                  style={{ left: ripple.x, top: ripple.y }}
                  aria-hidden="true"
                />
              )}
              <span className="vt-labels vt-labels-light">
                {phase === 'working'
                  ? '...'
                  : done
                  ? selectedLabel
                  : ctaLabel}
              </span>
              <span className="vt-labels vt-labels-dark" aria-hidden="true">
                {phase === 'working'
                  ? '...'
                  : done
                  ? selectedLabel
                  : ctaLabel}
              </span>
            </span>
            <span className="vt-chip" aria-hidden="true">
              <span className="vt-chip-bg" />
              {phase === 'working' ? (
                <span className="vt-spin" />
              ) : done ? (
                <Check className="vt-done" strokeWidth={2.5} />
              ) : (
                <span className="vt-arrows">
                  <ArrowRight />
                  <ArrowRight />
                </span>
              )}
            </span>
          </button>
        </motion.article>
      </div>
    </motion.div>
  );
}

/* ───────────────────────── toggle ───────────────────────── */

function BillingToggle({
  yearly,
  monthlyLabel,
  yearlyLabel,
  saveBadgeLabel,
  onToggle,
}: {
  yearly: boolean;
  monthlyLabel: string;
  yearlyLabel: string;
  saveBadgeLabel: string;
  onToggle: (v: boolean) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  return (
    <div className={reduced ? 'vt-billing-row vt-still' : 'vt-billing-row vt-in-up'}>
      <div className="vt-billing" role="group" aria-label="Billing interval">
        <button
          type="button"
          className={!yearly ? 'active' : undefined}
          onClick={() => onToggle(false)}
          aria-pressed={!yearly}
        >
          {monthlyLabel}
        </button>
        <button
          type="button"
          className={['vt-switch', yearly && 'vt-switch-on'].filter(Boolean).join(' ')}
          onClick={() => onToggle(!yearly)}
          role="switch"
          aria-checked={yearly}
          aria-label="Toggle annual billing"
        >
          <span className="vt-knob" />
        </button>
        <button
          type="button"
          className={yearly ? 'active' : undefined}
          onClick={() => onToggle(true)}
          aria-pressed={yearly}
        >
          {yearlyLabel}
          <span className="vt-save">{saveBadgeLabel}</span>
        </button>
      </div>
    </div>
  );
}

/* ───────────────────────── section ───────────────────────── */

export function VitraPricing({
  plans = DEFAULT_PLANS,
  image = IMAGES.backdrop,
  defaultYearly = false,
  defaultSelected,
  billing,
  selectedId: controlledSelectedId,
  showBillingToggle = true,
  currency = '$',
  currencyPosition = 'prefix',
  ctaLabel = 'Get started',
  popularLabel = 'Popular',
  selectedLabel = 'Selected',
  monthlyLabel = 'Monthly',
  yearlyLabel = 'Yearly',
  saveBadgeLabel = '-20%',
  perMonthLabel = '/ month',
  tilt = 5,
  water = true,
  onSelect,
  onBillingChange,
  className,
}: VitraPricingProps) {
  const rawId = useId();
  const filterId = `vt-water-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [internalYearly, setInternalYearly] = useState(defaultYearly);
  const [internalSelected, setInternalSelected] = useState<string | null>(defaultSelected ?? null);

  const yearly = billing ? billing === 'yearly' : internalYearly;
  const selected = controlledSelectedId !== undefined ? controlledSelectedId : internalSelected;

  const turb = useRef<SVGFETurbulenceElement>(null);
  const reduced = useReducedMotion() ?? false;
  const [hasImage, setHasImage] = useState(true);

  useLayoutEffect(() => {
    setHasImage(Boolean(image));
  }, [image]);

  useEffect(() => {
    if (!water || reduced) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const s = (now - t0) / 1000;
      const a = 0.011 + Math.sin(s * 0.45) * 0.0025;
      const b = 0.017 + Math.cos(s * 0.35) * 0.003;
      turb.current?.setAttribute('baseFrequency', `${a.toFixed(4)} ${b.toFixed(4)}`);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [water, reduced]);

  const onToggle = (next: boolean) => {
    if (!billing) setInternalYearly(next);
    onBillingChange?.(next ? 'yearly' : 'monthly');
  };

  return (
    <section className={['vt-root', className].filter(Boolean).join(' ')}>
      {water && (
        <svg className="vt-svg-def" aria-hidden="true" width="0" height="0">
          <defs>
            <filter id={filterId} x="-10%" y="-10%" width="120%" height="120%">
              <feTurbulence
                ref={turb}
                type="fractalNoise"
                baseFrequency="0.011 0.017"
                numOctaves={2}
                seed={7}
                result="noise"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="noise"
                scale={14}
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>
        </svg>
      )}

      <div className="vt-bg" aria-hidden="true">
        {hasImage && (
          <img
            src={image}
            alt=""
            onError={() => setHasImage(false)}
            className="vt-bg-img"
            style={water && !reduced ? { filter: `url(#${filterId})` } : undefined}
          />
        )}
        <div className="vt-bg-mesh" />
        <div className="vt-bg-vignette" />
      </div>

      <div className="vt-inner">
        {showBillingToggle && (
          <BillingToggle
            yearly={yearly}
            monthlyLabel={monthlyLabel}
            yearlyLabel={yearlyLabel}
            saveBadgeLabel={saveBadgeLabel}
            onToggle={onToggle}
          />
        )}

        <div className="vt-grid" role="list">
          {plans.map((p, i) => (
            <div key={p.id} role="listitem" className="vt-grid-item">
              <Card
                plan={p}
                index={i}
                yearly={yearly}
                currency={currency}
                currencyPosition={currencyPosition}
                ctaLabel={ctaLabel}
                popularLabel={popularLabel}
                selectedLabel={selectedLabel}
                perMonthLabel={perMonthLabel}
                selected={selected === p.id}
                water={water}
                tilt={tilt}
                onSelect={() => {
                  if (controlledSelectedId === undefined) setInternalSelected(p.id);
                  onSelect?.(p, yearly ? 'yearly' : 'monthly');
                }}
              />
            </div>
          ))}
        </div>
      </div>

      <style>{css}</style>
    </section>
  );
}

/* ───────────────────────── styles ───────────────────────── */

const css = `
.vt-root {
  position: relative;
  width: 100%;
  overflow: hidden;
  border-radius: 24px;
  padding: clamp(28px, 4vw, 52px) clamp(16px, 3vw, 36px);
  color: #f8fafc;
  background: #070b14;
  isolation: isolate;
}

.vt-svg-def {
  position: absolute;
  width: 0;
  height: 0;
  pointer-events: none;
}

.vt-bg {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}

.vt-bg-img {
  position: absolute;
  inset: -4%;
  width: 108%;
  height: 108%;
  object-fit: cover;
  opacity: 0.72;
  transform: scale(1.03);
}

.vt-bg-mesh {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(60% 55% at 18% 15%, rgba(56, 107, 246, 0.36), transparent 65%),
    radial-gradient(50% 50% at 82% 20%, rgba(16, 185, 129, 0.2), transparent 60%),
    radial-gradient(55% 60% at 52% 95%, rgba(34, 78, 224, 0.28), transparent 68%);
  mix-blend-mode: screen;
}

.vt-bg-vignette {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(6, 10, 20, 0.42) 0%,
    rgba(6, 10, 20, 0.62) 55%,
    rgba(6, 10, 20, 0.86) 100%
  );
}

.vt-inner {
  position: relative;
  z-index: 2;
  max-width: 1120px;
  margin: 0 auto;
}

/* ── Billing Toggle ── */
.vt-billing-row {
  display: flex;
  justify-content: center;
  margin-bottom: clamp(24px, 3.2vw, 36px);
}

.vt-billing {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.22);
}

.vt-billing > button:not(.vt-switch) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: transparent;
  border: 0;
  padding: 5px 8px;
  font-size: 0.82rem;
  font-weight: 600;
  color: rgba(226, 232, 240, 0.68);
  cursor: pointer;
  border-radius: 999px;
  transition: color 0.2s ease, background 0.2s ease;
  white-space: nowrap;
}

.vt-billing > button:not(.vt-switch).active {
  color: #ffffff;
}

.vt-switch {
  position: relative;
  width: 44px;
  height: 24px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.14);
  cursor: pointer;
  padding: 2px;
  transition: background 0.28s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.28s ease;
}

.vt-switch-on {
  background: linear-gradient(135deg, #386bf6, #10b981);
  border-color: rgba(255, 255, 255, 0.38);
}

.vt-knob {
  display: block;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
  transform: translateX(0);
  transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
}

.vt-switch-on .vt-knob {
  transform: translateX(20px);
}

.vt-save {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 0.68rem;
  font-weight: 700;
  color: #a7f3d0;
  background: rgba(16, 185, 129, 0.22);
  border: 1px solid rgba(16, 185, 129, 0.38);
}

/* ── Grid ── */
.vt-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: clamp(16px, 2.2vw, 24px);
  align-items: stretch;
}

@media (max-width: 960px) {
  .vt-grid {
    grid-template-columns: 1fr;
    max-width: 480px;
    margin: 0 auto;
  }
}

.vt-grid-item {
  display: flex;
}

.vt-card-wrap {
  display: flex;
  flex: 1;
  width: 100%;
}

.vt-slot {
  display: flex;
  flex: 1;
  width: 100%;
}

.vt-lift {
  display: flex;
  flex: 1;
  width: 100%;
  animation: vt-lift 5.4s ease-in-out infinite;
}

/* ── Glass Card ── */
.vt-card {
  --mx: 50%;
  --my: 30%;
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  padding: clamp(22px, 2.6vw, 30px);
  border-radius: 22px;
  background: linear-gradient(
    160deg,
    rgba(255, 255, 255, 0.13) 0%,
    rgba(255, 255, 255, 0.06) 52%,
    rgba(12, 18, 36, 0.45) 100%
  );
  border: 1px solid rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(22px) saturate(150%);
  -webkit-backdrop-filter: blur(22px) saturate(150%);
  box-shadow:
    0 24px 54px rgba(2, 6, 18, 0.52),
    inset 0 1px 0 rgba(255, 255, 255, 0.28);
  overflow: hidden;
  transition:
    border-color 0.3s ease,
    box-shadow 0.3s ease,
    transform 0.3s ease;
}

.vt-card-pop {
  background: linear-gradient(
    160deg,
    rgba(97, 155, 255, 0.22) 0%,
    rgba(255, 255, 255, 0.09) 48%,
    rgba(14, 24, 52, 0.56) 100%
  );
  border-color: rgba(140, 184, 255, 0.48);
  box-shadow:
    0 28px 66px rgba(17, 42, 140, 0.45),
    0 0 0 1px rgba(140, 184, 255, 0.22),
    inset 0 1px 0 rgba(255, 255, 255, 0.42);
}

.vt-card-hover {
  border-color: rgba(255, 255, 255, 0.34);
}

.vt-card-picked {
  border-color: rgba(52, 211, 153, 0.72) !important;
  box-shadow:
    0 26px 64px rgba(16, 185, 129, 0.26),
    0 0 0 1.5px rgba(52, 211, 153, 0.42),
    inset 0 1px 0 rgba(255, 255, 255, 0.42);
}

.vt-rim {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 1px;
  background: linear-gradient(
    135deg,
    rgba(255, 255, 255, 0.42),
    rgba(255, 255, 255, 0.04) 45%,
    rgba(97, 155, 255, 0.28)
  );
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  pointer-events: none;
}

.vt-sheen {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 15% 0%, rgba(255, 255, 255, 0.16), transparent 52%);
  pointer-events: none;
}

.vt-glare {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    300px circle at var(--mx) var(--my),
    rgba(255, 255, 255, 0.15),
    transparent 65%
  );
  opacity: 0;
  transition: opacity 0.28s ease;
  pointer-events: none;
}

.vt-card-hover .vt-glare {
  opacity: 1;
}

.vt-sweep {
  position: absolute;
  top: -35%;
  left: -70%;
  width: 55%;
  height: 170%;
  background: linear-gradient(
    90deg,
    transparent,
    rgba(255, 255, 255, 0.14),
    transparent
  );
  transform: rotate(22deg);
  animation: vt-sweep 6.5s ease-in-out infinite;
  pointer-events: none;
}

.vt-pop {
  position: absolute;
  top: 16px;
  right: 16px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.03em;
  color: #e0ecff;
  background: rgba(56, 107, 246, 0.34);
  border: 1px solid rgba(140, 184, 255, 0.5);
  backdrop-filter: blur(10px);
}

/* ── Header / Price ── */
.vt-head {
  position: relative;
  z-index: 1;
  padding-right: 76px;
}

.vt-amount {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}

.vt-price {
  display: inline-flex;
  align-items: baseline;
  font-size: clamp(1.65rem, 2.7vw, 2.25rem);
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.15;
  color: #ffffff;
}

.vt-cur {
  font-size: 0.65em;
  font-weight: 700;
  color: rgba(226, 232, 240, 0.86);
  margin-right: 3px;
}

.vt-cur-suffix {
  margin-right: 0;
  margin-left: 5px;
  font-size: 0.54em;
}

.vt-odo {
  display: inline-flex;
  align-items: baseline;
  line-height: 1.15;
}

.vt-odo-col {
  display: inline-block;
  height: 1.15em;
  overflow: hidden;
  vertical-align: bottom;
}

.vt-odo-strip {
  display: flex;
  flex-direction: column;
  height: 1000%;
  transition: transform 0.55s cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform;
}

.vt-odo-digit {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 10%;
}

.vt-odo-sep {
  display: inline-block;
  padding: 0 0.5px;
}

.vt-per {
  font-size: 0.78rem;
  font-weight: 500;
  color: rgba(203, 213, 225, 0.78);
  white-space: nowrap;
}

.vt-name {
  font-size: 1.05rem;
  font-weight: 700;
  color: #ffffff;
  margin: 0;
}

.vt-bonus-pill {
  display: inline-flex;
  align-items: center;
  margin-top: 6px;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 700;
  color: #fde68a;
  background: rgba(245, 158, 11, 0.2);
  border: 1px solid rgba(251, 191, 36, 0.42);
}

.vt-desc {
  margin: 4px 0 0;
  font-size: 0.78rem;
  line-height: 1.5;
  color: rgba(203, 213, 225, 0.76);
}

.vt-rule {
  border: 0;
  height: 1px;
  margin: 16px 0;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0.22),
    rgba(255, 255, 255, 0.06)
  );
}

/* ── Feature List ── */
.vt-feats {
  position: relative;
  z-index: 1;
  list-style: none;
  margin: 0 0 22px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
}

.vt-feat {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 0.82rem;
  line-height: 1.5;
  color: rgba(241, 245, 249, 0.9);
  opacity: 0;
  transform: translateY(8px);
  animation: vt-up 0.45s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  animation-delay: var(--d, 0.2s);
}

.vt-feat.vt-still {
  opacity: 1;
  transform: none;
  animation: none;
}

.vt-feat-ic {
  width: 18px;
  height: 18px;
  margin-top: 2px;
  flex-shrink: 0;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #86efac;
  background: rgba(16, 185, 129, 0.18);
  border: 1px solid rgba(110, 231, 183, 0.34);
}

.vt-feat-ic svg {
  width: 11px;
  height: 11px;
}

/* ── CTA Button ── */
.vt-cta {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 5px;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  background: rgba(255, 255, 255, 0.08);
  color: #ffffff;
  cursor: pointer;
  overflow: hidden;
  transition: border-color 0.25s ease, transform 0.2s ease, background 0.25s ease;
}

.vt-cta:hover {
  border-color: rgba(255, 255, 255, 0.48);
  background: rgba(255, 255, 255, 0.13);
}

.vt-cta:active {
  transform: scale(0.988);
}

.vt-cta-pop {
  border-color: rgba(140, 184, 255, 0.55);
  background: rgba(56, 107, 246, 0.25);
}

.vt-cta-done {
  border-color: rgba(52, 211, 153, 0.68);
  background: rgba(16, 185, 129, 0.24);
}

.vt-cta-body {
  position: relative;
  flex: 1;
  height: 38px;
  border-radius: 10px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 12px;
}

.vt-cta-fill {
  position: absolute;
  inset: 0;
  background: linear-gradient(135deg, #ffffff, #dbeafe);
  transform: scaleX(0);
  transform-origin: left center;
  transition: transform 0.35s cubic-bezier(0.16, 1, 0.3, 1);
}

.vt-cta:hover .vt-cta-fill {
  transform: scaleX(1);
}

.vt-cta-done .vt-cta-fill {
  background: linear-gradient(135deg, #6ee7b7, #34d399);
  transform: scaleX(1);
}

.vt-cta-shine {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.25), transparent);
  transform: translateX(-100%);
  transition: transform 0.55s ease;
  pointer-events: none;
}

.vt-cta:hover .vt-cta-shine {
  transform: translateX(100%);
}

.vt-ripple {
  position: absolute;
  width: 12px;
  height: 12px;
  margin-left: -6px;
  margin-top: -6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.5);
  animation: vt-ripple 0.55s ease-out forwards;
  pointer-events: none;
}

.vt-labels {
  position: relative;
  z-index: 1;
  font-size: 0.82rem;
  font-weight: 700;
  white-space: nowrap;
  transition: opacity 0.22s ease, transform 0.22s ease;
}

.vt-labels-light {
  color: #ffffff;
}

.vt-labels-dark {
  position: absolute;
  color: #091326;
  opacity: 0;
  transform: translateY(4px);
}

.vt-cta:hover .vt-labels-light,
.vt-cta-done .vt-labels-light {
  opacity: 0;
  transform: translateY(-4px);
}

.vt-cta:hover .vt-labels-dark,
.vt-cta-done .vt-labels-dark {
  opacity: 1;
  transform: translateY(0);
}

.vt-chip {
  position: relative;
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  border-radius: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
}

.vt-chip-bg {
  position: absolute;
  inset: 0;
  background: rgba(255, 255, 255, 0.14);
  opacity: 0;
  transition: opacity 0.25s ease;
}

.vt-cta:hover .vt-chip-bg {
  opacity: 1;
}

.vt-arrows {
  position: relative;
  z-index: 1;
  display: inline-flex;
  width: 16px;
  height: 16px;
  overflow: hidden;
}

.vt-arrows svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
}

.vt-cta:hover .vt-arrows svg {
  transform: translateX(-16px);
}

.vt-spin {
  width: 15px;
  height: 15px;
  border-radius: 999px;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #ffffff;
  animation: vt-spin 0.65s linear infinite;
}

.vt-done {
  width: 16px;
  height: 16px;
  color: #a7f3d0;
}

/* ── Animations ── */
.vt-in-up {
  animation: vt-up 0.5s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}

.vt-still {
  animation: none !important;
  transition: none !important;
}

@keyframes vt-lift {
  0%, 100% {
    transform: translateY(0px);
  }
  50% {
    transform: translateY(-5px);
  }
}

@keyframes vt-sweep {
  0%, 60% {
    transform: translateX(0) rotate(22deg);
    opacity: 0;
  }
  75% {
    opacity: 1;
  }
  100% {
    transform: translateX(360%) rotate(22deg);
    opacity: 0;
  }
}

@keyframes vt-up {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes vt-ripple {
  from {
    transform: scale(1);
    opacity: 0.75;
  }
  to {
    transform: scale(26);
    opacity: 0;
  }
}

@keyframes vt-spin {
  to {
    transform: rotate(360deg);
  }
}
`;
