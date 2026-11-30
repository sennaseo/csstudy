// =============================================================
// MascotStage — 홈 가운데의 살아 있는 3D 고양이 + 행동 버튼 3개
//
// 고양이 본체는 mascot.html(별도 페이지)이고 여기선 iframe 으로 띄우기만 한다.
// 왜 iframe?
// - three.js 가 앱 본 번들에 섞이지 않는다 → 다른 탭 첫 로딩이 느려지지 않는다.
// - 원래 다른 앱(WebView)용으로 만든 고양이 코드를 거의 그대로 쓸 수 있다.
// 탭하면 움찔, 끌면 고개 돌림, 길게 누르면 쓰다듬기 — 전부 iframe 안에서 처리한다.
//
// 버튼 → iframe 으로 postMessage (iframe 이 'ready' 를 보낸 뒤에만):
// - 🍪 간식 주기: 쿠키 1개 소모, mode eat → EAT_MS 뒤 idle (쿠키는 문제를 맞히면 1개씩 — addCookie)
// - 🧶 놀아주기: pulse (한 번 통통)
// - 💤 잠자기:   sleep on/off (눈 감은 얼굴 유지). 간식·놀기를 누르면 깬다.
//
// 맨 위 유리 카드 = 이름·레벨 + 게이지 3개
// - 배부름: 간식 +25, 시간당 -4 / 기분: 놀기 +12·쓰다듬기 +8, 시간당 -3
// - 친밀도: 간식·놀기·쓰다듬기·톡 마다 경험치, 100 이면 레벨업
// 저장은 localStorage 한 칸(csstudy-pet) — 공부 기록(스토어/서버 동기화)과 섞지 않는다.
// ponytail: 줄어드는 양은 홈을 연 순간에 몰아서 계산(열려 있는 동안엔 안 줄어듦).
// =============================================================

import { useEffect, useRef, useState } from "react";

const SRC = `${import.meta.env.BASE_URL}mascot.html`;
const EAT_MS = 7000; // 간식 한 번 = 쿠키 먹는 동작 두 바퀴쯤 (eat 클립 3.6초 루프)
const KEY = "csstudy-pet";

type Pet = { food: number; mood: number; xp: number; level: number; cookies: number; at: number };

const clamp = (n: number) => Math.max(0, Math.min(100, n));

function load(): Pet {
  const fresh: Pet = { food: 60, mood: 60, xp: 0, level: 1, cookies: 3, at: Date.now() };
  let p = fresh;
  try {
    p = { ...fresh, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    /* 깨진 값이면 새로 시작 */
  }
  const hours = (Date.now() - p.at) / 3_600_000;
  return { ...p, food: clamp(p.food - hours * 4), mood: clamp(p.mood - hours * 3), at: Date.now() };
}

/** 문제를 맞히면 퀴즈 화면이 부른다 — 쿠키 1개 적립 (간식 주기에 쓴다). */
export function addCookie() {
  const p = load();
  localStorage.setItem(KEY, JSON.stringify({ ...p, cookies: p.cookies + 1 }));
}

export function MascotStage() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [eating, setEating] = useState(false);
  const [sleeping, setSleeping] = useState(false);
  const [pet, setPet] = useState(load);

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(pet)), [pet]);

  const gain = (d: Partial<Pet>) =>
    setPet((p) => {
      let xp = p.xp + (d.xp ?? 0);
      let level = p.level;
      while (xp >= 100) {
        xp -= 100;
        level++;
      }
      return {
        ...p,
        food: clamp(p.food + (d.food ?? 0)),
        mood: clamp(p.mood + (d.mood ?? 0)),
        cookies: p.cookies + (d.cookies ?? 0),
        xp,
        level,
        at: Date.now(),
      };
    });

  const send = (msg: object) => frame.current?.contentWindow?.postMessage(msg, "*");

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.data?.source !== "mascot3d") return;
      if (e.data.type === "ready") setReady(true);
      if (e.data.type === "pet") gain({ mood: 8, xp: 6 });
      if (e.data.type === "tap") gain({ xp: 1 });
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  useEffect(() => {
    if (ready) send({ type: "sleep", value: sleeping });
  }, [ready, sleeping]);

  useEffect(() => {
    if (!eating) return;
    send({ type: "mode", value: "eat" });
    const t = setTimeout(() => {
      send({ type: "mode", value: "idle" });
      setEating(false);
    }, EAT_MS);
    return () => clearTimeout(t);
  }, [eating]);

  const feed = () => {
    if (pet.cookies < 1) return;
    setSleeping(false);
    setEating(true);
    gain({ food: 25, xp: 10, cookies: -1 });
  };
  const play = () => {
    setSleeping(false);
    send({ type: "pulse" });
    gain({ mood: 12, food: -3, xp: 5 });
  };

  return (
    <div>
      {/* 맨 위: 이름·레벨 + 게이지 3개 (유리 카드) */}
      <section aria-label="고양이 상태" className="glass rounded-3xl px-4 py-3">
        <p className="flex items-center gap-2 text-base font-bold text-ink-900">
          먼지
          <span className="rounded-full bg-white/70 px-2 py-0.5 text-xs tabular-nums text-ink-700">Lv.{pet.level}</span>
        </p>
        <div className="mt-2 grid grid-cols-3 gap-3">
          <Gauge label="배부름" icon="🍪" value={pet.food} color="bg-duo-bee" />
          <Gauge label="기분" icon="💗" value={pet.mood} color="bg-[#F472B6]" />
          <Gauge label="친밀도" icon="✨" value={pet.xp} color="bg-accent" />
        </div>
      </section>
      <iframe
        ref={frame}
        src={SRC}
        title="마스코트 고양이 — 눌러 보거나 길게 눌러 쓰다듬어 보세요"
        // 장식이라 키보드 탭 순서에선 뺀다 (손가락으로만 노는 공간)
        tabIndex={-1}
        className="block h-[clamp(140px,calc(100dvh_-_560px_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom)),300px)] w-full border-0 bg-transparent"
      />
      <div className="mt-2 grid grid-cols-3 gap-2">
        <Action
          icon="🍪"
          label={eating ? "먹는 중…" : `간식 주기 ${pet.cookies}`}
          onClick={feed}
          disabled={!ready || eating || pet.cookies < 1}
        />
        <Action icon="🧶" label="놀아주기" onClick={play} disabled={!ready || eating} />
        <Action
          icon={sleeping ? "☀️" : "💤"}
          label={sleeping ? "깨우기" : "잠자기"}
          onClick={() => setSleeping((s) => !s)}
          disabled={!ready || eating}
        />
      </div>
    </div>
  );
}

function Action({ icon, label, onClick, disabled }: { icon: string; label: string; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="glass flex flex-col items-center gap-0.5 rounded-2xl py-2.5 font-bold text-ink-900 transition-transform active:scale-95 disabled:opacity-50"
    >
      <span aria-hidden className="text-xl">{icon}</span>
      <span className="text-sm">{label}</span>
    </button>
  );
}

function Gauge({ label, icon, value, color }: { label: string; icon: string; value: number; color: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-semibold text-ink-700">
        <span aria-hidden>{icon}</span> {label}
      </p>
      <div
        className="mt-1 h-2 overflow-hidden rounded-full bg-white/70"
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(value)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={`h-full rounded-full transition-[width] duration-500 ${color}`} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}
