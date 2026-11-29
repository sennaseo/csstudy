// =============================================================
// PetRoom — 고양이 키우기 화면 (홈 고양이의 "⤢ 크게" 로 연다)
//
// 화면: 위 = 이름·레벨·닫기, 가운데 = 말풍선 + 3D 고양이(iframe), 아래 = 게이지 3개 + 행동 버튼 2개.
// 게이지
// - 배부름: 간식을 주면 +25. 시간이 지나면 줄어든다(시간당 -4).
// - 기분:   놀아주거나 쓰다듬으면 오른다. 시간당 -3.
// - 친밀도: 쓰다듬기·간식·놀기마다 쌓이는 경험치. 100 이 차면 레벨업.
// 저장은 localStorage 한 칸 — 공부 기록(스토어/서버 동기화)과 섞지 않으려고 따로 둔다.
// 쓰다듬기는 고양이를 꾹 누르면 iframe 안에서 일어나고, iframe 이 보내는 'pet' 메시지로 알 수 있다.
// ponytail: 줄어드는 양은 연 순간에 몰아서 계산(열려 있는 동안엔 안 줄어듦). 알림·공부 연동은 필요해지면.
// =============================================================

import { useEffect, useRef, useState } from "react";

const KEY = "csstudy-pet";
const SRC = `${import.meta.env.BASE_URL}mascot.html`;
const EAT_MS = 7000; // 간식 한 번 = 쿠키 먹는 동작 두 바퀴쯤 (eat 클립 3.6초 루프)

type Pet = { food: number; mood: number; xp: number; level: number; at: number };

const clamp = (n: number) => Math.max(0, Math.min(100, n));

function load(): Pet {
  const fresh: Pet = { food: 60, mood: 60, xp: 0, level: 1, at: Date.now() };
  let p = fresh;
  try {
    p = { ...fresh, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    /* 깨진 값이면 새로 시작 */
  }
  const hours = (Date.now() - p.at) / 3_600_000;
  return { ...p, food: clamp(p.food - hours * 4), mood: clamp(p.mood - hours * 3), at: Date.now() };
}

function lineFor(p: Pet, eating: boolean) {
  if (eating) return "냠냠… 이거 맛있다!";
  if (p.food < 25) return "배고파요… 간식 주세요 🍪";
  if (p.mood < 25) return "심심해요. 같이 놀아요!";
  if (p.food > 80 && p.mood > 80) return "오늘 최고로 행복해요 💕";
  return "꾹 눌러서 쓰다듬어 줄래요?";
}

export function PetRoom({ onClose }: { onClose: () => void }) {
  const [pet, setPet] = useState(load);
  const [eating, setEating] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(pet)), [pet]);

  const gain = (d: Partial<Pet>) =>
    setPet((p) => {
      let xp = p.xp + (d.xp ?? 0);
      let level = p.level;
      while (xp >= 100) {
        xp -= 100;
        level++;
      }
      return { ...p, food: clamp(p.food + (d.food ?? 0)), mood: clamp(p.mood + (d.mood ?? 0)), xp, level, at: Date.now() };
    });

  const send = (msg: object) => ready.current && frame.current?.contentWindow?.postMessage(msg, "*");

  // iframe 이 보내는 신호: ready(이제 말 걸어도 됨), pet(꾹 눌러 쓰다듬기 시작), tap(톡)
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.data?.source !== "mascot3d") return;
      if (e.data.type === "ready") ready.current = true;
      if (e.data.type === "pet") gain({ mood: 8, xp: 6 });
      if (e.data.type === "tap") gain({ xp: 1 });
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // 간식: eat 모드로 바꿨다가 EAT_MS 뒤 원래대로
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
    if (eating || !ready.current) return;
    setEating(true);
    gain({ food: 25, xp: 10 });
  };
  const play = () => {
    if (eating) return;
    send({ type: "pulse" });
    gain({ mood: 12, food: -3, xp: 5 });
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-gradient-to-b from-[#FFF4EC] to-paper">
      {/* 위: 이름·레벨 + 닫기 */}
      <div className="flex items-center justify-between px-5 pt-4">
        <p className="flex items-center gap-2 text-lg font-bold text-ink-900">
          먼지
          <span className="rounded-full bg-white px-2 py-0.5 font-round text-xs tabular-nums text-ink-700 shadow-sm">
            Lv.{pet.level}
          </span>
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="flex h-10 w-10 items-center justify-center rounded-full text-xl text-ink-700 active:bg-black/5"
        >
          ✕
        </button>
      </div>

      {/* 가운데: 말풍선 + 고양이 */}
      <div className="relative flex min-h-0 flex-1 flex-col items-center">
        <p
          aria-live="polite"
          className="relative z-10 mt-3 rounded-2xl bg-white px-4 py-2 text-sm font-semibold text-ink-700 shadow-sm"
        >
          {lineFor(pet, eating)}
        </p>
        <iframe
          ref={frame}
          src={SRC}
          title="고양이 — 톡 누르기, 끌어서 돌리기, 꾹 눌러 쓰다듬기"
          className="-mt-6 block min-h-0 w-full flex-1 border-0 bg-transparent"
        />
      </div>

      {/* 아래: 게이지 + 행동 버튼 */}
      <div className="rounded-t-3xl bg-white px-5 pb-6 pt-5 shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
        <div className="space-y-2.5">
          <Gauge label="배부름" icon="🍪" value={pet.food} color="bg-duo-bee" />
          <Gauge label="기분" icon="💗" value={pet.mood} color="bg-[#F472B6]" />
          <Gauge label={`친밀도 Lv.${pet.level}`} icon="✨" value={pet.xp} color="bg-accent" />
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <Action icon="🍪" label={eating ? "먹는 중…" : "간식 주기"} onClick={feed} disabled={eating} />
          <Action icon="🧶" label="놀아주기" onClick={play} disabled={eating} />
        </div>
        <p className="mt-3 text-center text-xs text-ink-500">고양이를 꾹 누르면 쓰다듬을 수 있어요</p>
      </div>
    </div>
  );
}

function Gauge({ label, icon, value, color }: { label: string; icon: string; value: number; color: string }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className="w-5 text-center">{icon}</span>
      <span className="w-24 shrink-0 text-sm font-semibold text-ink-700">{label}</span>
      <div
        className="h-2.5 flex-1 overflow-hidden rounded-full bg-ink-100"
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

function Action({ icon, label, onClick, disabled }: { icon: string; label: string; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex flex-col items-center gap-1 rounded-2xl bg-ink-100 py-3 font-bold text-ink-900 transition-transform active:scale-95 disabled:opacity-50"
    >
      <span aria-hidden className="text-2xl">{icon}</span>
      <span className="text-sm">{label}</span>
    </button>
  );
}
