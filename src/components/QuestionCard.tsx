// =============================================================
// QuestionCard — 듀오링고식 퀴즈 카드 (다양한 출제 유형판)
//
// 구조 (초보자용 설명):
// - 스토어의 exercise.type 을 보고 유형별 서브 컴포넌트를 골라 렌더링한다.
//   (switch 하나로 분기 — discriminated union 덕분에 타입이 자동으로 좁혀짐)
// - 모든 유형은 채점 순간에 부모가 준 onGrade(correct) 하나만 부른다.
//   → 콤보/하트/사운드/컨페티 로직은 부모에 한 곳만 존재 (중복 제거).
// - 유형별 로컬 상태(고른 단어, 입력값 등)는 <article key={q.id}> 덕분에
//   문제가 바뀔 때 자동으로 리셋된다 (key 가 바뀌면 React 가 새로 마운트).
//
// 🔵 "선택 → 확인" 2단계 플로우 (듀오링고의 핵심 UX)
//   예전엔 보기를 탭하는 순간 바로 채점됐다. 지금은 두 걸음으로 나뉜다:
//     1걸음 = 탭 → "고르기"만 (파란 테두리로 표시, 다시 탭해서 바꿔도 됨)
//     2걸음 = 하단 고정 "확인" 버튼 → 그제서야 채점
//   왜 이렇게? 실수로 눌러서 목숨(하트)이 날아가는 억울함을 없애고,
//   "내가 답을 확정한다"는 통제감을 주기 때문이다.
//
//   구현 요령: 스토어는 손대지 않고 이 파일의 로컬 state(selected) 하나로 처리한다.
//   선택값은 여기(부모)에 두고, 각 유형 컴포넌트에는 값과 "고르는 함수"만 내려준다.
//   확인 버튼을 누르면 그때 기존 handleGrade(...) 를 부른다 → 채점 로직은 그대로.
//
// 📱 레이아웃: 화면 전체 높이를 세로로 3등분한다.
//   [본문(스크롤됨)] + [하단 고정 footer(확인 버튼 / 채점 후엔 피드백 시트)]
//   footer 가 본문을 가리지 않도록 본문 아래에 넉넉한 padding 을 준다.
//
//   ⚡ 예외: OX 는 "탭 즉시 채점"이다. 버튼 2개가 화면 절반씩이라 잘못 누를 일이
//   거의 없는데, 확인 단계를 한 번 더 거치게 하면 순수한 마찰일 뿐이라서.
//
// - 키보드 단축키: 1~4 = 보기 "선택", O/X = 즉시 채점, Enter = 확인(또는 다음).
// =============================================================

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useStudyStore } from "../store/useStudyStore";
import type {
  BlankExercise,
  ChoiceExercise,
  CodeExercise,
  FillExercise,
  MatchExercise,
  OrderExercise,
  OxExercise,
  Question,
  TypingExercise,
} from "../types";
import { findCharacter, stageOf } from "../data/characters";
import { gradeOrder, gradeTyping, keyTermsOf, shuffle, summaryOf } from "../utils/exercise";
import { intervalOf } from "../utils/srs";
import { Confetti } from "./Confetti";
import { addCookie } from "./MascotStage";
import { playSound, isMuted, toggleMute, vibrate } from "../utils/sound";
import { useBack } from "../utils/useBack";
import { useDialog } from "../utils/useDialog";

// ─── XP 표시값 — 스토어의 XP_BY_STATUS 와 같은 값을 쓴다 ───
// ⚠️ 스토어의 XP_BY_STATUS 가 export 가 아니라서 지금은 여기 상수로 둔다.
//    (원래는 import 해서 단일 소스로 만드는 게 맞다 — 총괄 판단 대기 중)
//    화면에 찍는 숫자를 여기 한 곳에서만 만들어, 최소한 "+12" 하드코딩이
//    여러 군데 흩어지는 일은 막는다.
const XP_UNDERSTOOD = 12;
const XP_FUZZY = 7;
const XP_UNKNOWN = 4;
/** 지금 이 채점 결과로 실제 기록될 XP. (정답+"몰랐어요" = fuzzy) */
const xpFor = (correct: boolean, unsure: boolean) =>
  !correct ? XP_UNKNOWN : unsure ? XP_FUZZY : XP_UNDERSTOOD;

// ─── 버디 한마디 — 문제 id 로 정해지는 랜덤(리렌더에도 안 바뀜) ───
// 버디는 풀이 중엔 조용히 있다가, 정답 시트에서만 짧게 칭찬한다.
// (풀이 중에 말을 걸면 집중을 깨므로 — 보상 순간에만 등장)
const CHEER_RIGHT = ["완벽해! 🎉", "그거지!!", "역시 천재야!", "찰떡같이 맞혔어!"];

/** 문자열 → 안정적인 인덱스 (같은 문제면 같은 대사). */
function pickLine(lines: string[], seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  return lines[h % lines.length];
}

// ─── 유형 공통: 스타일 헬퍼 ─────────────────────────────────
// 토스풍 차분한 톤: 회색 버튼 + 흰 카드 + 검정 Primary. 색 토큰은 tailwind.config.js 의 q.*

/** 답안 버튼의 5단 상태 스타일.
 *  대기(회색) / 선택(검정 테두리) / 정답(초록) / 내가 고른 오답(빨강) / 나머지(흐리게)
 *  색만으로 상태를 알리지 않도록 오른쪽에 "정답"/"내 답" 글자를 같이 둔다. */
// break-keep = 한국어를 단어(어절) 단위로만 줄바꿈. 없으면 "…이다/다" 처럼
// 한 글자만 둘째 줄로 떨어지는 고아 줄바꿈이 생긴다.
// min-h-[54px] = 손가락으로 누르기 편한 높이. 글이 길면 여러 줄로 늘어난다.
const BTN_BASE =
  "q-press flex w-full items-center gap-3 break-keep rounded-[14px] px-3.5 py-3 min-h-[54px] text-left text-base font-medium leading-snug text-q-ink disabled:cursor-default ";
const BTN_IDLE = BTN_BASE + "bg-q-btn hover:bg-q-hover";
/** 선택됨 — 흰 바탕 + 검정 테두리. 아직 채점 전이라는 신호. */
const BTN_PICKED = BTN_BASE + "bg-white ring-2 ring-inset ring-q-ink";
const BTN_RIGHT = BTN_BASE + "bg-q-ok-bg ring-[1.5px] ring-inset ring-q-ok-line";
const BTN_WRONG = BTN_BASE + "bg-q-ng-bg ring-[1.5px] ring-inset ring-q-ng-line";
const BTN_DIM = BTN_BASE + "bg-q-btn opacity-[.45]";

/** 검정 Primary 버튼(확인·다음) / 아직 누를 수 없을 때의 회색판. */
const BTN_PRIMARY =
  "q-press min-h-[54px] rounded-[14px] bg-q-ink px-5 text-base font-bold text-white hover:opacity-90";
const BTN_PRIMARY_OFF =
  "min-h-[54px] cursor-not-allowed rounded-[14px] bg-q-btn px-5 text-base font-bold text-q-muted";

type DotState = "idle" | "picked" | "right" | "wrong" | "dim";

/** 보기 왼쪽의 24px 번호 배지 — 흰 네모 + 흐린 숫자. 선택=검정, 정답=초록, 오답=빨강으로 채워진다. */
function NumBadge({ state, index }: { state: DotState; index: number }) {
  const cls = {
    idle: "bg-white text-q-muted",
    picked: "bg-q-ink text-white",
    right: "bg-q-ok text-white",
    wrong: "bg-q-ng text-white",
    dim: "bg-white text-q-muted",
  }[state];
  return (
    <span
      aria-hidden
      className={
        "flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] text-[13px] font-bold " + cls
      }
    >
      {index}
    </span>
  );
}

/** 채점 후 보기 오른쪽 글자 — 색을 못 구분해도 어느 게 정답인지 읽힌다. */
function Mark({ state }: { state: DotState }) {
  if (state === "right") return <span className="shrink-0 text-[13px] font-bold text-q-ok">정답</span>;
  if (state === "wrong") return <span className="shrink-0 text-[13px] font-bold text-q-ng">내 답</span>;
  return null;
}

/** 유형별 안내 문구 — 분야 태그 옆에 흐리게 붙는다. */
const PROMPT_BY_TYPE: Record<string, string> = {
  choice: "4지선다",
  blank: "빈칸 채우기",
  ox: "OX",
  typing: "직접 입력",
  speak: "내 말로 설명",
  match: "짝 맞추기",
  code: "코드 고르기",
  order: "코드 순서 맞추기",
  fill: "코드 빈칸 채우기",
};

/** 하단 키보드 단축키 안내 — 물리 키보드가 있는 sm 이상에서만 보인다. */
const KEY_HINT_BY_TYPE: Record<string, string> = {
  choice: "1~4 로 고르고 Enter",
  blank: "숫자키로 단어를 고르고 Enter",
  ox: "O / X 키로 바로 채점돼요",
};

/** 자체 제출 버튼이 있는 유형(typing/speak/match/code/order/fill)의 하단 한 줄.
 *  "위에서 답을 제출해주세요" 같은 빈 안내 대신, 그 유형에서 진짜 필요한 팁을 준다. */
const SUBMIT_HINT_BY_TYPE: Record<string, string> = {
  typing: "입력하고 Enter — 오타 1글자는 봐줘요",
  speak: "직접 써본 뒤 정답과 나란히 비교해요",
  match: "4쌍을 모두 연결하면 자동으로 채점돼요",
  code: "질문에 맞는 코드를 골라요 — 🔍 로 전체 보기",
  order: "줄을 눌러 위로 쌓아요 — 괄호와 들여쓰기가 단서",
  fill: "채운 칸을 누르면 다시 비워져요",
};

/** 문장 상자(빈칸·타이핑·OX·매칭 공통) — 흰 카드 안의 연회색 상자. */
const SENTENCE_CARD =
  "break-keep rounded-[14px] bg-q-btn p-4 text-base font-semibold leading-relaxed text-q-ink";

// ─── ① 객관식 ──────────────────────────────────────────────
// 탭 = 선택만. 채점은 부모의 "확인" 버튼이 한다.

function ChoiceView({
  ex,
  picked,
  onPick,
  onGiveUp,
}: {
  ex: ChoiceExercise;
  /** 지금 고른 보기의 qid (아직 안 골랐으면 null) */
  picked: string | null;
  onPick: (qid: string) => void;
  /** "모르겠어요" — 즉시 오답 처리. */
  onGiveUp: () => void;
}) {
  const graded = useStudyStore((s) => s.graded);
  const selectedQid = useStudyStore((s) => s.selectedQid);

  /** 보기 하나의 상태 — 버튼 색과 왼쪽 동그라미가 같은 값을 쓴다. */
  const stateOf = (c: { qid: string; correct: boolean }): DotState => {
    if (!graded) return c.qid === picked ? "picked" : "idle";
    if (c.correct) return "right";
    if (c.qid === selectedQid) return "wrong";
    return "dim";
  };
  const CLS: Record<DotState, string> = {
    idle: BTN_IDLE,
    picked: BTN_PICKED,
    right: BTN_RIGHT,
    wrong: BTN_WRONG,
    dim: BTN_DIM,
  };

  return (
    <div className="flex flex-col gap-2" role="radiogroup" aria-label="보기 목록">
      {ex.choices.map((c, i) => {
        const st = stateOf(c);
        return (
          <button
            key={c.qid}
            onClick={() => !graded && onPick(c.qid)}
            disabled={graded}
            // 색만으로 선택 상태를 알리면 스크린리더 사용자는 알 수 없다 → radio 시맨틱.
            role="radio"
            aria-checked={c.qid === picked}
            className={CLS[st]}
          >
            <NumBadge state={st} index={i + 1} />
            <span className="min-w-0 flex-1">{c.text}</span>
            <Mark state={st} />
          </button>
        );
      })}

      {/* 보기 목록과 분리된 "모르겠어요" — 찍기를 강요하지 않는 탈출구.
          보기 배열에 5번째로 끼워넣지 않는 이유: 채점이 'qid === 문제 id' 라
          가짜 qid 를 넣으면 채점·숫자 단축키가 다 꼬인다.
          누르면 바로 오답 처리 → 해설을 보고 넘어간다. */}
      {!graded && (
        <button
          onClick={onGiveUp}
          className="mt-1 min-h-11 self-center px-3 text-sm font-semibold text-q-muted underline decoration-q-line underline-offset-4 hover:text-q-ink2"
        >
          모르겠어요
        </button>
      )}
    </div>
  );
}

// ─── ② 빈칸 채우기 ─────────────────────────────────────────

function BlankView({
  ex,
  picked,
  onPick,
}: {
  ex: BlankExercise;
  /** 지금 고른 단어 (아직 안 골랐으면 null) */
  picked: string | null;
  onPick: (word: string) => void;
}) {
  const graded = useStudyStore((s) => s.graded);

  // 빈칸 표시: 안 골랐으면 점선 밑줄, 골랐으면 그 단어를 넣어서 문장을 미리 읽어볼 수 있게.
  // 채점 전엔 파란 틴트(=가안), 채점 후엔 초록/빨강(=결과)으로 색이 바뀐다.
  const blankEl = !picked ? (
    <span className="mx-1 inline-block min-w-[72px] border-b-2 border-dashed border-q-muted align-baseline">
      &nbsp;
    </span>
  ) : (
    <span
      className={
        "mx-1 rounded-lg px-2 py-0.5 font-bold " +
        (!graded
          ? "bg-white text-q-ink ring-2 ring-inset ring-q-ink"
          : picked === ex.answer
          ? "bg-q-ok-bg text-q-ok"
          : "bg-q-ng-bg text-q-ng line-through")
      }
    >
      {picked}
    </span>
  );

  // 단어 칩은 짧아서 번호 배지 대신, 채점 후 ✓/✕ 를 글자 뒤에 붙인다.
  // 보기 버튼 스타일을 재사용하되 칩 크기(44px·rounded-xl)로만 덮어쓴다.
  const CHIP = " !w-auto !min-h-11 !rounded-xl !py-2 !gap-2";
  const wordCls = (w: string) => {
    if (!graded) return (w === picked ? BTN_PICKED : BTN_IDLE) + CHIP;
    if (w === ex.answer) return BTN_RIGHT + CHIP;
    if (w === picked) return BTN_WRONG + CHIP;
    return BTN_DIM + CHIP;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className={SENTENCE_CARD}>
        {ex.before}
        {blankEl}
        {ex.after}
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="단어 은행">
        {ex.bank.map((w, i) => (
          <button
            key={w}
            onClick={() => !graded && onPick(w)}
            disabled={graded}
            role="radio"
            aria-checked={w === picked}
            className={wordCls(w)}
          >
            {/* 숫자키 힌트라 모바일에선 숨김 — 객관식과 통일 */}
            <span className="hidden text-[13px] font-bold text-q-muted sm:inline">{i + 1}</span>
            {w}
            {graded && w === ex.answer && <span aria-hidden className="font-bold text-q-ok">✓</span>}
            {graded && w === picked && w !== ex.answer && (
              <span aria-hidden className="font-bold text-q-ng">✕</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── ③ OX 퀴즈 ─────────────────────────────────────────────
// 탭 즉시 채점 — 확인 버튼 없음. 내가 뭘 골랐는지는 따로 저장하지 않고
// "맞혔는가(lastCorrect)"에서 거꾸로 계산한다: 맞혔으면 정답 쪽, 틀렸으면 반대쪽.

function OxView({ ex, onGrade }: { ex: OxExercise; onGrade: (correct: boolean) => void }) {
  const graded = useStudyStore((s) => s.graded);
  const lastCorrect = useStudyStore((s) => s.lastCorrect);
  /** 채점 후 내가 고른 쪽 (O=true). 채점 전엔 null. */
  const said = graded ? (lastCorrect ? ex.isTrue : !ex.isTrue) : null;

  const stateOf = (isO: boolean): DotState => {
    if (!graded) return "idle";
    if (isO === ex.isTrue) return "right";
    if (said === isO) return "wrong";
    return "dim";
  };
  // 보기 버튼 상태 스타일을 그대로 쓰고, 큰 정사각형 모양으로만 덮어쓴다.
  const CLS: Record<DotState, string> = {
    idle: BTN_IDLE,
    picked: BTN_PICKED,
    right: BTN_RIGHT,
    wrong: BTN_WRONG,
    dim: BTN_DIM,
  };
  const SQUARE = " min-h-[120px] flex-1 !flex-col !justify-center !gap-0.5 !text-center";

  const oxButton = (isO: boolean) => {
    const st = stateOf(isO);
    return (
      <button
        onClick={() => !graded && onGrade(isO === ex.isTrue)}
        disabled={graded}
        role="radio"
        aria-checked={said === isO}
        aria-label={isO ? "맞아요 (O)" : "아니에요 (X)"}
        className={CLS[st] + SQUARE}
      >
        <span
          className={
            "text-[44px] font-extrabold leading-none tracking-normal " +
            (st === "right" ? "text-q-ok" : st === "wrong" ? "text-q-ng" : "")
          }
        >
          {isO ? "O" : "X"}
        </span>
        <span
          className={
            "text-[13px] " +
            (st === "right"
              ? "font-bold text-q-ok"
              : st === "wrong"
              ? "font-bold text-q-ng"
              : "font-medium text-q-muted")
          }
        >
          {st === "right" ? "정답" : st === "wrong" ? "내 답" : isO ? "맞아요" : "아니에요"}
        </span>
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className={SENTENCE_CARD}>{ex.statement}</div>
      <div className="flex gap-2.5" role="radiogroup" aria-label="맞으면 O, 틀리면 X">
        {oxButton(true)}
        {oxButton(false)}
      </div>
    </div>
  );
}

// ─── ④ 직접 타이핑 ─────────────────────────────────────────
// 이 유형은 입력창 옆에 자체 "확인" 버튼이 있으므로 2단계 플로우를 따로 만들 필요가 없다.
// (입력 자체가 이미 "선택"이고, 버튼이 "확인"이다.)

function TypingView({
  ex,
  onGrade,
}: {
  ex: TypingExercise;
  onGrade: (correct: boolean) => void;
}) {
  const graded = useStudyStore((s) => s.graded);
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  const submit = () => {
    if (graded || input.trim() === "") return;
    onGrade(gradeTyping(input, ex.answer));
  };

  const correct = graded && gradeTyping(input, ex.answer);

  return (
    <div className="flex flex-col gap-4">
      <div className={SENTENCE_CARD}>
        {ex.before}
        <span
          className={
            "mx-1 inline-block rounded-lg px-2 py-0.5 font-bold " +
            (!graded
              ? "border-b-2 border-dashed border-q-muted text-q-muted"
              : correct
              ? "bg-q-ok-bg text-q-ok"
              : "bg-q-ng-bg text-q-ng")
          }
        >
          {graded ? input : "?"}
        </span>
        {ex.after}
      </div>

      <div className="flex gap-2">
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation(); // 전역 Enter(확인/다음)와 충돌 방지
              submit();
            }
          }}
          disabled={graded}
          placeholder="용어 입력"
          // 포커스 표시는 전역 파란 outline 대신 검정 링(카드 톤에 맞춤) — 키보드 사용자도 보인다.
          className="h-[54px] w-full min-w-0 rounded-[14px] bg-q-btn px-4 text-base font-semibold text-q-ink outline-none ring-inset transition-shadow placeholder:text-q-muted focus:ring-2 focus:ring-q-ink focus-visible:outline-none disabled:text-q-ink2 disabled:ring-0"
        />
        <button
          onClick={submit}
          disabled={graded || input.trim() === ""}
          className={
            "shrink-0 " +
            // 비활성은 opacity 가 아니라 "진짜 회색"으로 갈아끼운다.
            (graded || input.trim() === "" ? BTN_PRIMARY_OFF : BTN_PRIMARY)
          }
        >
          확인
        </button>
      </div>
    </div>
  );
}

// ─── ⑤ 직접 써서 설명하기 (셀프 설명) ─────────────────────
// 예전엔 "입으로 소리 내어 설명"이었는데, 지하철·도서관에선 못 하고 말한 걸 남겨 둘 수도 없었다.
// 그래서 입력창에 내 말로 직접 쓰게 바꿨다. 유형 이름(speak)은 저장된 기록과 맞추려고 그대로 둔다.

/** 너무 짧으면 "설명"이 아니다 — 단어 하나 쓰고 정답만 열어보는 걸 막는 최소 글자 수. */
const MIN_WRITE = 8;

function SpeakView({ q, onGrade }: { q: Question; onGrade: (correct: boolean) => void }) {
  const graded = useStudyStore((s) => s.graded);
  const [text, setText] = useState("");
  const [revealed, setRevealed] = useState(false); // 정답을 열어봤는지
  const enough = text.trim().length >= MIN_WRITE;

  if (graded) return null; // 채점 후에는 하단 피드백 시트가 정답을 보여준다

  // 정답 요약의 핵심 단어가 내 답에 들어갔는지 — 채점이 아니라 스스로 평가할 때 보는 힌트.
  const terms = keyTermsOf(summaryOf(q));
  const lower = text.toLowerCase();
  const hit = terms.filter((t) => lower.includes(t.toLowerCase()));

  return (
    <div className="flex flex-col gap-4">
      {!revealed ? (
        <>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            // 입력 중 키(Enter, 숫자, O/X)가 화면 전체 단축키로 새지 않게 막는다. 줄바꿈은 그대로 된다.
            onKeyDown={(e) => e.stopPropagation()}
            rows={5}
            autoFocus
            placeholder="면접관에게 설명하듯 내 말로 써 보세요. 한두 문장이면 충분해요."
            className="w-full resize-y rounded-[14px] bg-q-btn p-4 text-base leading-relaxed text-q-ink outline-none ring-inset transition-shadow placeholder:text-q-muted focus:ring-2 focus:ring-q-ink focus-visible:outline-none"
          />
          <button
            onClick={() => {
              playSound("click");
              setRevealed(true);
            }}
            disabled={!enough}
            // "확인" 버튼 = 검정 Primary. 덜 썼으면 진짜 회색.
            className={"w-full " + (enough ? BTN_PRIMARY : BTN_PRIMARY_OFF)}
          >
            {enough ? "다 썼어요 — 정답과 비교 🔍" : `조금 더 써 보세요 (${text.trim().length}/${MIN_WRITE}자)`}
          </button>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <span className="px-1 text-[13px] font-bold text-q-muted">내가 쓴 답</span>
            <div className="whitespace-pre-wrap break-keep rounded-[14px] bg-q-btn p-4 text-[15px] leading-[1.7] text-q-ink">
              {text}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="px-1 text-[13px] font-bold text-q-ok">모범 답안</span>
            <div className="break-keep rounded-[14px] bg-q-ok-bg p-4 text-[15px] leading-[1.7] text-q-ink2 ring-[1.5px] ring-inset ring-q-ok-line">
              {q.answer}
            </div>
          </div>
          {terms.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 px-1">
              <span className="text-[13px] font-bold text-q-muted">
                핵심 단어 {hit.length}/{terms.length}
              </span>
              {terms.map((t) => {
                const ok = hit.includes(t);
                return (
                  <span
                    key={t}
                    className={
                      "rounded-lg px-2.5 py-0.5 text-[13px] font-bold " +
                      (ok ? "bg-q-ok-bg text-q-ok" : "bg-q-btn text-q-ink2")
                    }
                  >
                    {ok ? "✓ " : ""}
                    {t}
                  </span>
                );
              })}
            </div>
          )}
          <p className="break-keep text-center text-[13px] font-medium text-q-muted">
            내 설명, 핵심을 짚었나요? (단어가 달라도 뜻이 맞으면 맞은 거예요)
          </p>
          <div className="sticky bottom-0 flex gap-2 bg-white py-2">
            <button onClick={() => onGrade(true)} className={BTN_PRIMARY + " flex-1 !px-2"}>
              맞게 썼어요
            </button>
            {/* "아직 헷갈려요"는 잘못이 아니다 — 빨강 대신 중립 회색 버튼. */}
            <button
              onClick={() => onGrade(false)}
              className="q-press min-h-[54px] flex-1 rounded-[14px] bg-q-btn px-2 text-base font-bold text-q-ink hover:bg-q-hover"
            >
              아직 헷갈려요
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ─── ⑦ 코드 고르기 ─────────────────────────────────────────
// 2×2 칸마다 코드 미리보기(앞 몇 줄 + 아래 흐림). 칸을 누르면 고르고, 🔍 를 누르면 모달로 전체 코드.
// 고를 때는 주석을 뺀 코드, 채점 뒤엔 주석까지 든 원본을 모달에서 볼 수 있다(주석이 곧 해설).

/** 코드 전체 보기 모달 — 줄 번호가 붙은 코드 판. */
function CodeModal({
  code,
  title,
  onClose,
  onPick,
}: {
  code: string;
  title: string;
  onClose: () => void;
  onPick?: () => void;
}) {
  useBack(onClose, true);
  const dialogRef = useDialog<HTMLDivElement>(onClose);
  const lines = code.split("\n");
  // body 로 빼서 그린다 — 문제 카드의 등장·흔들림 애니메이션(transform) 안에 두면 fixed 가 화면이 아니라 카드에 붙는다.
  return createPortal(
    <div ref={dialogRef} tabIndex={-1} className="fixed inset-0 z-50 flex flex-col justify-end outline-none sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div aria-hidden onClick={onClose} className="absolute inset-0 bg-q-ink/50" />
      <div className="relative mx-auto flex max-h-[85dvh] w-full max-w-xl animate-slide-up flex-col gap-3 rounded-t-[24px] bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-sheet sm:rounded-[24px]">
        <div className="flex items-center justify-between px-1">
          <span className="text-[15px] font-bold text-q-ink">{title}</span>
          <button onClick={onClose} aria-label="닫기" className="q-press min-h-11 rounded-xl bg-q-btn px-4 text-sm font-bold text-q-ink2">
            닫기
          </button>
        </div>
        <div className="min-h-0 overflow-auto rounded-[14px] bg-q-code py-3 ring-1 ring-inset ring-q-line">
          <pre className="font-mono text-[12.5px] leading-relaxed text-q-ink">
            {lines.map((l, i) => (
              <div key={i} className="flex">
                <span className="w-9 shrink-0 select-none pr-3 text-right text-q-muted">{i + 1}</span>
                <span className="whitespace-pre pr-4">{l || " "}</span>
              </div>
            ))}
          </pre>
        </div>
        {onPick && (
          <button
            onClick={onPick}
            className={BTN_PRIMARY}
          >
            이 코드 고르기
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}

function CodeView({ ex, onGrade }: { ex: CodeExercise; onGrade: (correct: boolean) => void }) {
  const graded = useStudyStore((s) => s.graded);
  const [picked, setPicked] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number | null>(null); // 모달로 연 칸 번호

  const submit = () => {
    const opt = ex.options.find((o) => o.qid === picked);
    if (!opt || graded) return;
    onGrade(opt.correct);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        {ex.options.map((o, i) => {
          const isPicked = picked === o.qid;
          const st: DotState = graded ? (o.correct ? "right" : isPicked ? "wrong" : "dim") : isPicked ? "picked" : "idle";
          const tone = graded
            ? o.correct
              ? "bg-q-ok-bg ring-2 ring-q-ok-line"
              : isPicked
              ? "bg-q-ng-bg ring-2 ring-q-ng-line"
              : "bg-q-btn opacity-60"
            : isPicked
            ? "bg-white ring-2 ring-q-ink"
            : "bg-q-btn";
          return (
            <div key={o.qid} className={"relative min-w-0 rounded-[14px] transition-shadow " + tone}>
              {/* 아래로 갈수록 흐려져서(mask) "더 있다"는 느낌 — 전체는 돋보기로 */}
              <button
                type="button"
                onClick={() => {
                  if (graded) return setZoom(i);
                  playSound("click");
                  setPicked(o.qid);
                }}
                aria-pressed={isPicked}
                aria-label={`${i + 1}번 코드 ${graded ? "보기" : "고르기"}`}
                className="flex h-44 w-full flex-col items-start overflow-hidden rounded-[14px] p-3 pt-11 text-left [mask-image:linear-gradient(to_bottom,black_70%,transparent)]"
              >
                <pre className="whitespace-pre font-mono text-[10.5px] leading-[1.45] text-q-ink">{o.code}</pre>
              </button>
              <span className="pointer-events-none absolute left-2.5 top-2.5 flex items-center gap-1.5">
                <NumBadge state={st} index={i + 1} />
                <Mark state={st} />
              </span>
              <button
                type="button"
                onClick={() => setZoom(i)}
                aria-label={`${i + 1}번 코드 전체 보기`}
                className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-xl text-sm"
              >
                🔍
              </button>
            </div>
          );
        })}
      </div>

      {!graded && (
        <button
          onClick={submit}
          disabled={!picked}
          className={"w-full " + (picked ? BTN_PRIMARY : BTN_PRIMARY_OFF)}
        >
          확인
        </button>
      )}

      {zoom !== null && (
        <CodeModal
          title={`${zoom + 1}번 코드${graded ? (ex.options[zoom].correct ? " — 정답 (주석 포함)" : " — 주석 포함") : ""}`}
          code={graded ? ex.options[zoom].full : ex.options[zoom].code}
          onClose={() => setZoom(null)}
          onPick={
            graded
              ? undefined
              : () => {
                  setPicked(ex.options[zoom].qid);
                  setZoom(null);
                }
          }
        />
      )}
    </div>
  );
}

// ─── ⑧ 코드 순서 맞추기 ────────────────────────────────────
// 섞인 코드 줄을 아래(줄 더미)에서 눌러 위(코드 판)에 차례로 쌓는다. 쌓인 줄을 누르면 다시 내려간다.
// 휴대폰에서 끌어다 놓기는 손가락이 코드를 가려서, 누르기로 했다.

function OrderView({ ex, onGrade }: { ex: OrderExercise; onGrade: (correct: boolean) => void }) {
  const graded = useStudyStore((s) => s.graded);
  const [placed, setPlaced] = useState<number[]>([]); // 쌓은 줄 id 순서
  const byId = new Map(ex.shuffled.map((it) => [it.id, it.text]));
  const answer = placed.map((id) => byId.get(id)!);
  const full = placed.length === ex.lines.length;
  const correct = graded && gradeOrder(answer, ex.lines);

  return (
    <div className="flex flex-col gap-4">
      {/* 코드 판 — 쌓인 줄 + 남은 빈 줄 자리 */}
      <div className="rounded-[14px] bg-q-code p-3 ring-1 ring-inset ring-q-line font-mono text-[12.5px] leading-relaxed">
        {ex.lines.map((_, i) => {
          const id = placed[i];
          const text = id === undefined ? null : byId.get(id)!;
          const ok = graded && text !== null && text.trim() === ex.lines[i].trim();
          return (
            <button
              key={i}
              type="button"
              disabled={graded || id === undefined}
              onClick={() => setPlaced((p) => p.filter((x) => x !== id))}
              className={
                "flex min-h-8 w-full items-start gap-2 rounded-md px-1.5 py-1.5 text-left " +
                (text === null
                  ? "border border-dashed border-q-line"
                  : graded
                  ? ok
                    ? "bg-q-ok-bg"
                    : "bg-q-ng-bg"
                  : "bg-white active:bg-q-hover")
              }
            >
              <span className="w-5 shrink-0 select-none text-right text-q-muted">{i + 1}</span>
              <span className="min-w-0 whitespace-pre-wrap break-all text-q-ink">{text ?? " "}</span>
            </button>
          );
        })}
      </div>

      {/* 줄 더미 — 아직 안 쓴 줄 */}
      {!graded && (
        <div className="flex flex-col gap-2">
          {ex.shuffled
            .filter((it) => !placed.includes(it.id))
            .map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => {
                  playSound("click");
                  setPlaced((p) => [...p, it.id]);
                }}
                className="q-press min-h-11 rounded-xl bg-q-btn px-3.5 py-2 text-left font-mono text-[13px] text-q-ink hover:bg-q-hover"
              >
                <span className="whitespace-pre-wrap break-all">{it.text.trim()}</span>
              </button>
            ))}
        </div>
      )}

      {graded && !correct && (
        <div className="flex flex-col gap-1.5">
          <span className="px-1 text-[13px] font-bold text-q-ok">정답 순서</span>
          <pre className="overflow-x-auto rounded-[14px] bg-q-ok-bg p-3 font-mono text-[12.5px] leading-relaxed text-q-ink ring-[1.5px] ring-inset ring-q-ok-line">
            {ex.lines.join("\n")}
          </pre>
        </div>
      )}

      {!graded && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setPlaced([])}
            disabled={placed.length === 0}
            className="q-press min-h-[54px] rounded-[14px] bg-q-btn px-5 text-base font-bold text-q-ink disabled:text-q-muted"
          >
            다시
          </button>
          <button
            type="button"
            onClick={() => onGrade(gradeOrder(answer, ex.lines))}
            disabled={!full}
            className={"flex-1 " + (full ? BTN_PRIMARY : BTN_PRIMARY_OFF)}
          >
            확인
          </button>
        </div>
      )}
    </div>
  );
}

// ─── ⑨ 코드 빈칸 채우기 (토큰 키보드) ──────────────────────
// 코드 판의 빈칸을 아래 토큰 키보드로 채운다. 지금 채울 칸은 검정 테두리다.
// 토큰을 누르면 첫 빈 칸에 들어가고, 채운 칸을 누르면 비워진다. ⌫ = 마지막 채운 칸 지우기, ↺ = 전부 비우기.

function FillView({ ex, onGrade }: { ex: FillExercise; onGrade: (correct: boolean) => void }) {
  const graded = useStudyStore((s) => s.graded);
  const [filled, setFilled] = useState<(string | null)[]>(() => ex.answers.map(() => null));
  const [order, setOrder] = useState<number[]>([]); // 채운 순서 (⌫ 용)
  const nextEmpty = filled.findIndex((f) => f === null);
  const full = nextEmpty === -1;

  const put = (tok: string) => {
    if (graded || full) return;
    playSound("click");
    setFilled((f) => f.map((x, i) => (i === nextEmpty ? tok : x)));
    setOrder((o) => [...o, nextEmpty]);
  };
  const clear = (i: number) => {
    if (graded) return;
    setFilled((f) => f.map((x, j) => (j === i ? null : x)));
    setOrder((o) => o.filter((j) => j !== i));
  };
  const backspace = () => {
    const last = order[order.length - 1];
    if (last !== undefined) clear(last);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* 코드 판 */}
      <div className="overflow-x-auto rounded-[14px] bg-q-code p-4 font-mono text-[13px] leading-[2.3] text-q-ink ring-1 ring-inset ring-q-line">
        {ex.lines.map((line, li) => (
          <div key={li} className="whitespace-pre">
            {line.map((part, pi) => {
              if (typeof part === "string") return <span key={pi}>{part}</span>;
              const i = part.blank;
              const v = filled[i];
              const ok = graded && v === ex.answers[i];
              const width = `${Math.max(ex.answers[i].length, 3) + 1.5}ch`;
              return (
                <button
                  key={pi}
                  type="button"
                  onClick={() => clear(i)}
                  disabled={graded || v === null}
                  style={{ minWidth: width }}
                  className={
                    "mx-0.5 inline-block rounded-md border-2 px-1 text-center align-middle leading-6 " +
                    (graded
                      ? ok
                        ? "border-q-ok-line bg-q-ok-bg text-q-ok"
                        : "border-q-ng-line bg-q-ng-bg text-q-ng"
                      : v !== null
                      ? "border-q-ink bg-white font-bold text-q-ink"
                      : i === nextEmpty
                      ? "border-q-ink bg-white"
                      : "border-dashed border-q-muted")
                  }
                >
                  {v ?? " "}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* 틀린 칸의 정답 */}
      {graded && filled.some((v, i) => v !== ex.answers[i]) && (
        <p className="px-1 font-mono text-[13px] font-bold text-q-ok">
          정답: {ex.answers.map((a, i) => `${i + 1}) ${a}`).join("   ")}
        </p>
      )}

      {/* 토큰 키보드 */}
      {!graded && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => { setFilled(ex.answers.map(() => null)); setOrder([]); }} aria-label="전부 비우기" className="flex q-press h-11 w-11 items-center justify-center rounded-xl bg-q-btn text-lg text-q-ink2">
              ↺
            </button>
            <button type="button" onClick={backspace} aria-label="마지막 칸 지우기" className="flex q-press h-11 w-11 items-center justify-center rounded-xl bg-q-btn text-base text-q-ink2">
              ⌫
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {ex.bank.map((tok) => {
              const used = filled.includes(tok);
              return (
                <button
                  key={tok}
                  type="button"
                  onClick={() => put(tok)}
                  disabled={used || full}
                  className={
                    "q-press min-h-11 rounded-xl bg-q-btn px-3.5 font-mono text-[14px] " +
                    (used ? "text-q-muted opacity-50" : "font-medium text-q-ink hover:bg-q-hover")
                  }
                >
                  {tok}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!graded && (
        <button
          type="button"
          onClick={() => onGrade(filled.every((v, i) => v === ex.answers[i]))}
          disabled={!full}
          className={"w-full " + (full ? BTN_PRIMARY : BTN_PRIMARY_OFF)}
        >
          확인
        </button>
      )}
    </div>
  );
}

// ─── ⑥ 선 연결하기 (매칭) ──────────────────────────────────

// 왜 2열을 버렸나 — 360px 2열은 셀 폭 141px라 27자짜리 요약도 3줄이 된다.
// 전폭(328px)이면 1~2줄 — 객관식과 같은 조건.
// 그래서 "좌우 짝 고르기" 를 "질문 1개씩 순서대로 + 설명 4개 전폭" 으로 바꿨다.
function MatchView({ ex, onGrade }: { ex: MatchExercise; onGrade: (correct: boolean) => void }) {
  const graded = useStudyStore((s) => s.graded);
  // 질문 순서와 설명 위치를 따로 섞는다 — 첫 렌더에만 (lazy init).
  const [order] = useState(() => shuffle(ex.pairs)); // 물어보는 순서
  const [defs] = useState(() => shuffle(ex.pairs)); // 설명 버튼 위치 (고정)
  const [idx, setIdx] = useState(0); // 지금 몇 번째 질문인가
  const [matched, setMatched] = useState<Set<string>>(new Set()); // 완성된 qid 들
  const [wrongFlash, setWrongFlash] = useState<string | null>(null); // 방금 틀린 설명 qid
  // ref 가 아니라 state 다 — ref 를 바꿔도 React 는 다시 그리지 않아서
  // "실수 N번" 문구가 다음 리렌더까지 옛날 숫자로 남아 있었다.
  const [mistakes, setMistakes] = useState(0);

  const current = order[idx];

  const pickDef = (qid: string) => {
    if (graded || !current || matched.has(qid)) return;
    if (qid === current.qid) {
      // 짝 완성! 다음 질문으로 넘어간다.
      playSound("click");
      const next = new Set(matched);
      next.add(qid);
      setMatched(next);
      setIdx((i) => i + 1);
      // 전부 연결 → 실수 없이 끝냈을 때만 정답 처리
      if (next.size === ex.pairs.length) onGrade(mistakes === 0);
    } else {
      setMistakes((m) => m + 1);
      vibrate([60, 40, 60]);
      setWrongFlash(qid);
      setTimeout(() => setWrongFlash(null), 500);
    }
  };

  const defCls = (qid: string) => {
    if (matched.has(qid)) return BTN_RIGHT + " opacity-70";
    if (wrongFlash === qid) return BTN_WRONG + " shake";
    return BTN_IDLE;
  };

  return (
    <div className="flex flex-col gap-3">
      {/* 진행 캡션 — 질문을 하나씩 주므로 "몇 개 남았나"를 대신 알려준다. */}
      <p className="text-center text-[13px] font-semibold tabular-nums text-q-muted">
        {Math.min(idx + 1, ex.pairs.length)} / {ex.pairs.length}
      </p>

      {/* 지금 답할 질문 하나 */}
      <div className={SENTENCE_CARD}>{current ? `Q. ${current.term}` : "모두 연결했어요!"}</div>

      {/* 설명 4개 — 전폭이라 객관식 보기와 완전히 같은 조건이 된다. */}
      <div className="flex flex-col gap-2">
        {defs.map((d) => (
          <button
            key={d.qid}
            onClick={() => pickDef(d.qid)}
            disabled={graded || matched.has(d.qid)}
            className={defCls(d.qid)}
          >
            <span className="min-w-0 flex-1">{d.def}</span>
            {matched.has(d.qid) && (
              <span aria-hidden className="shrink-0 font-bold text-q-ok">
                ✓
              </span>
            )}
          </button>
        ))}
      </div>

      {mistakes > 0 && !graded && (
        <p className="text-center text-sm font-semibold text-q-ng" aria-live="polite">
          앗, 실수 {mistakes}번 — 그래도 끝까지 연결해보자!
        </p>
      )}
    </div>
  );
}

// ─── 본체 ──────────────────────────────────────────────────

/** 2단계 플로우를 쓰는 유형들 — 이 유형일 때만 하단 "확인" 버튼이 뜬다.
 *  ox 는 탭 즉시 채점이라 빠졌고, typing/speak/match 는 유형 안에 자기 제출 단계가 있다. */
const TWO_STEP_TYPES = ["choice", "blank"] as const;

/** 하루(ms) — SRS 간격(ms)을 "N일"로 바꿀 때 쓴다. */
const DAY_MS = 86400000;

export function QuestionCard() {
  const q = useStudyStore((s) => s.currentQuestion);
  const exercise = useStudyStore((s) => s.exercise);
  const graded = useStudyStore((s) => s.graded);
  const lastCorrect = useStudyStore((s) => s.lastCorrect);
  const combo = useStudyStore((s) => s.combo);
  const mode = useStudyStore((s) => s.mode);
  const gradeExercise = useStudyStore((s) => s.gradeExercise);
  const continueQuiz = useStudyStore((s) => s.continueQuiz);
  const unsure = useStudyStore((s) => s.unsure);
  const toggleUnsure = useStudyStore((s) => s.toggleUnsure);
  const pickRandom = useStudyStore((s) => s.pickRandom);
  // 피드백 시트용 — "다음 복습 N일 뒤", "결과 보기" 판정, 버디 한마디.
  const records = useStudyStore((s) => s.records);
  const lessonIndex = useStudyStore((s) => s.lessonIndex);
  const lessonQueue = useStudyStore((s) => s.lessonQueue);
  const lessonCorrect = useStudyStore((s) => s.lessonCorrect);
  const hearts = useStudyStore((s) => s.hearts);
  const activeBuddyId = useStudyStore((s) => s.activeBuddyId);
  const buddies = useStudyStore((s) => s.buddies);

  const [burstId, setBurstId] = useState(0);
  const [shake, setShake] = useState(false);
  const [floatText, setFloatText] = useState<string | null>(null);
  // 음소거 — 진짜 값은 sound.ts 가 들고 있고(localStorage 에 저장), 여기선 화면 갱신용 사본만 둔다.
  const [muted, setMuted] = useState(isMuted);

  // 🔵 2단계 플로우의 심장 — "아직 채점 안 한, 내가 고른 답".
  //   choice → 보기의 qid / blank → 단어. (ox 는 즉시 채점이라 여기 안 쓴다)
  //   문제가 바뀔 때(q.id 변경) useEffect 로 비워준다.
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => setSelected(null), [q?.id]);

  // 📜 스크롤 두 가지 — 둘 다 조기 return 위에 둔다 (훅 순서 규칙).
  //  ① 채점 순간: 보기(본문)를 화면 위로 끌어올린다. 안 그러면 시트가 올라오면서
  //     본문이 짧아져 "내가 뭘 골랐는지" 가 화면 밖으로 밀린다.
  const exerciseRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (graded) exerciseRef.current?.scrollIntoView({ block: "start" });
  }, [graded]);
  //  ② 문제가 바뀔 때: 스크롤 컨테이너가 <article key={q.id}> 바깥이라
  //     key 리마운트로 지워지지 않는다 → scrollTop 이 남아 다음 문제가 중간부터 보였다.
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [q?.id]);

  const isCorrect = graded && lastCorrect === true;
  const isTwoStep = !!exercise && (TWO_STEP_TYPES as readonly string[]).includes(exercise.type);
  /** q.question 을 큰 제목으로 띄워도 되는 유형인가. (match 만 제외 — 아래 주석) */
  const showTitle = !!exercise && exercise.type !== "match";

  /** 모든 유형이 공유하는 채점 처리 — 사운드/컨페티/XP 플로트까지 한 곳에서. */
  const handleGrade = (correct: boolean, selectedQid?: string) => {
    if (graded) return;
    gradeExercise(correct, selectedQid ?? null);
    const nextCombo = correct ? combo + 1 : 0;

    // 이 시점의 unsure 는 항상 false(문제가 바뀔 때 스토어가 초기화한다) →
    // 뜨는 숫자는 "지금 기록될 XP" 와 일치한다. 이후 "몰랐어요"를 누르면
    // 아래 피드백 시트의 XP 표시가 unsure 를 반영해 다시 계산된다.
    const xp = xpFor(correct, false);

    if (correct) {
      setBurstId((b) => b + 1);
      playSound("correct");
      vibrate(30);
      addCookie();
      setFloatText(nextCombo >= 2 ? `+${xp} 🔥x${nextCombo} 🍪+1` : `+${xp} 🍪+1`);
    } else {
      setShake(true);
      playSound("wrong");
      vibrate([60, 40, 60]);
      setFloatText(`+${xpFor(false, false)}`);
    }
    setTimeout(() => {
      setShake(false);
      setFloatText(null);
    }, 1100);
  };

  /** 하단 "확인" 버튼 — 로컬 selected 를 실제 채점으로 넘기는 다리.
   *  유형마다 "정답이란 무엇인가"가 다르므로 여기서 한 번씩 번역해준다. */
  const handleCheck = () => {
    if (graded || selected === null || !q || !exercise) return;
    switch (exercise.type) {
      case "choice":
        // 보기의 qid 가 현재 문제의 id 와 같으면 정답 (원래 그 문제의 답이니까).
        handleGrade(selected === q.id, selected);
        break;
      case "blank":
        handleGrade(selected === exercise.answer);
        break;
    }
  };

  const handleContinue = () => {
    playSound("click");
    continueQuiz();
  };

  // ── 키보드 단축키 ────────────────────────────────────────
  //  1~4 = 보기/단어 "선택"(즉시 채점 아님), o/x = 즉시 채점,
  //  Enter = 채점 전이면 확인 / 채점 후면 다음.
  // 렌더마다 리스너를 새로 달지 않으려고 ref 에 최신 컨텍스트를 담아둔다.
  const keyCtx = useRef({ graded, exercise, q, selected, setSelected, handleCheck, handleContinue, handleGrade });
  keyCtx.current = { graded, exercise, q, selected, setSelected, handleCheck, handleContinue, handleGrade };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // input 에 타이핑 중이면 전역 단축키는 잠시 꺼둔다 (타이핑 유형 보호).
      if (e.target instanceof HTMLInputElement) return;
      const ctx = keyCtx.current;
      if (e.key === "Enter") {
        const btn = e.target instanceof HTMLButtonElement ? e.target : null;
        const onRadio = btn?.getAttribute("role") === "radio";
        // 일반 버튼(몰랐어요·✕·🔊·건너뛰기·모르겠어요)의 Enter 는 그 버튼의 클릭에 맡긴다.
        // 보기 radio 는 예외 — 골랐으면 Enter = 확인. 아직 안 골랐으면 radio 자체 클릭(선택/OX 채점).
        if (btn && !onRadio) return;
        if (onRadio && !ctx.graded && ctx.selected === null) return;
        e.preventDefault();
        if (ctx.graded) ctx.handleContinue();
        else if (ctx.selected !== null) ctx.handleCheck();
        return;
      }
      if (ctx.graded || !ctx.exercise || !ctx.q) return;

      const ex = ctx.exercise;
      const n = Number(e.key);
      // 객관식: 숫자키로 그 보기를 "고른다" (다시 눌러 바꿔도 됨)
      if (ex.type === "choice" && n >= 1 && n <= ex.choices.length) {
        ctx.setSelected(ex.choices[n - 1].qid);
      }
      // 빈칸: 숫자키로 단어 은행에서 고른다
      if (ex.type === "blank" && n >= 1 && n <= ex.bank.length) {
        ctx.setSelected(ex.bank[n - 1]);
      }
      // OX 는 o/x 키로 바로 채점 (한/영 상관없이 소문자 비교)
      if (ex.type === "ox") {
        const k = e.key.toLowerCase();
        if (k === "o" || k === "x") ctx.handleGrade((k === "o") === ex.isTrue);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // ⚠️ 조기 return 은 반드시 "모든 useState/useEffect 아래"에 둔다.
  //    React 는 렌더마다 훅이 같은 순서·같은 개수로 불리는 걸 전제로 동작하는데,
  //    훅보다 위에서 return 해버리면 어떤 렌더엔 훅이 3개, 어떤 렌더엔 5개가 되어 터진다.
  //    (비유: 출석을 늘 같은 순서로 불러야 이름과 번호가 안 엉킨다.)
  if (!q || !exercise) {
    return (
      <div className="rounded-2xl border border-ink-200 bg-white p-6 font-semibold text-ink-500">
        선택된 카테고리에 문제가 없습니다.
        <button
          onClick={pickRandom}
          className="ml-2 min-h-11 font-bold text-accent underline-offset-2 hover:underline"
        >
          다시 시도
        </button>
      </div>
    );
  }

  /** 유형별 본문 렌더링 — discriminated union 이라 각 분기에서 타입 자동 확정. */
  const renderExercise = () => {
    switch (exercise.type) {
      case "choice":
        return (
          <ChoiceView
            ex={exercise}
            picked={selected}
            onPick={setSelected}
            onGiveUp={() => handleGrade(false)}
          />
        );
      case "blank":
        return <BlankView ex={exercise} picked={selected} onPick={setSelected} />;
      case "ox":
        return <OxView ex={exercise} onGrade={handleGrade} />;
      case "typing":
        return <TypingView ex={exercise} onGrade={handleGrade} />;
      case "speak":
        return <SpeakView q={q} onGrade={handleGrade} />;
      case "match":
        return <MatchView ex={exercise} onGrade={handleGrade} />;
      case "code":
        return <CodeView ex={exercise} onGrade={handleGrade} />;
      case "order":
        return <OrderView ex={exercise} onGrade={handleGrade} />;
      case "fill":
        return <FillView ex={exercise} onGrade={handleGrade} />;
    }
  };

  // ── 피드백 시트에 쓸 값들 (채점 후에만 의미가 있다) ──

  /** 오답일 때 "정답은 「…」이에요" 에 넣을 짧은 정답. speak 는 이미 정답을 봤으니 없음. */
  const correctShort = (() => {
    switch (exercise.type) {
      case "choice":
        return exercise.choices.find((c) => c.correct)?.text ?? null;
      case "blank":
      case "typing":
        return exercise.answer;
      case "ox":
        return exercise.isTrue ? "O" : "X";
      default:
        return null;
    }
  })();

  /** 다음 복습까지 며칠? — "다음" 을 누르면 reviewCount 가 +1 되므로 미리 +1 해서 계산. */
  const nextReviewDays = Math.round(intervalOf((records[q.id]?.reviewCount ?? 0) + 1) / DAY_MS);

  /** 이 "다음" 버튼이 결과 화면으로 가는가?
   *  - 랜덤은 끝이 없다.
   *  - 레슨에서 하트를 다 잃으면 바로 실패 결과로 간다.
   *  - 큐의 마지막 문제라도, 레슨은 하나라도 틀렸으면 처음부터 다시(리트라이)라 결과가 아니다.
   *  (스토어 continueQuiz 의 분기와 같은 조건을 읽기만 한다) */
  const isLastQuestion = lessonIndex === lessonQueue.length - 1;
  const goesToResult =
    mode !== "random" &&
    ((mode === "lesson" && !isCorrect && hearts <= 0) ||
      (isLastQuestion &&
        (mode !== "lesson" || lessonCorrect + (isCorrect ? 1 : 0) === lessonQueue.length)));

  /** 정답 시트에만 나오는 버디 — 아트 작게 + 한마디. 버디가 없으면 생략. */
  const buddyChar = activeBuddyId ? findCharacter(activeBuddyId) : undefined;
  const buddyRec = activeBuddyId ? buddies[activeBuddyId] : undefined;
  const buddyArt =
    buddyChar && buddyRec ? buddyChar.stages[stageOf(buddyRec.xp) - 1].art.join("\n") : null;

  return (
    // 부모(App)가 만든 flex-col 안에서 이 컴포넌트가 "본문 + 하단 footer" 두 층을 담당한다.
    // flex-1 min-h-0 = 남는 세로 공간을 다 차지하되, 넘치면 안쪽에서 스크롤 (min-h-0 이 없으면
    // flex 자식이 내용 높이만큼 부풀어서 스크롤이 안 생긴다 — flexbox 의 유명한 함정).
    <div className="relative flex min-h-0 flex-1 flex-col">
      <Confetti burstId={burstId} />

      {/* ── 본문: 여기만 스크롤된다 ── */}
      {/* -mx-4 px-4 = 카드 그림자가 스크롤 상자 가장자리에서 잘리지 않게 옆 여백을 안쪽으로 들인다. */}
      <div ref={scrollRef} className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4 pt-1">
        {/* 흰 카드 한 장 — 태그·제목·코드·보기가 모두 이 안에 있다. */}
        <article
          key={q.id}
          className="q-enter flex flex-col rounded-[24px] bg-white px-[22px] pb-[22px] pt-[26px] shadow-q-card max-[380px]:rounded-[20px] max-[380px]:px-[18px] max-[380px]:pb-[18px] max-[380px]:pt-[22px]"
        >
          {/* 메타 줄: [분야 태그] 유형 + 오른쪽 건너뛰기/음소거 */}
          <header className="mb-3.5 flex items-center justify-between gap-2">
            <p className="flex min-w-0 items-center gap-2">
              <span className="inline-flex h-[26px] min-w-0 items-center truncate rounded-lg bg-q-btn px-2.5 text-[13px] font-bold text-q-ink2">
                {q.category}
              </span>
              <span className="shrink-0 text-[13px] font-medium text-q-muted">
                {PROMPT_BY_TYPE[exercise.type]}
              </span>
            </p>
            {/* -my-2.5 -mr-2 = 44px 터치 영역은 지키되 메타 줄 높이(26px)는 부풀리지 않는다. */}
            <div className="-my-2.5 -mr-2 flex shrink-0 items-center">
              {mode === "random" && (
                <button
                  onClick={pickRandom}
                  className="min-h-11 rounded-xl px-3 text-[13px] font-semibold text-q-muted transition-colors hover:bg-q-btn hover:text-q-ink"
                  title="다음 문제"
                >
                  건너뛰기 →
                </button>
              )}
              {/* 🔇 음소거 — 지하철/도서관용. 설정은 새로고침해도 남는다. */}
              <button
                onClick={() => setMuted(toggleMute())}
                aria-label={muted ? "소리 켜기" : "소리 끄기"}
                aria-pressed={muted}
                title={muted ? "소리 켜기" : "소리 끄기"}
                className="min-h-11 min-w-11 rounded-xl text-base transition-colors hover:bg-q-btn"
              >
                {muted ? "🔇" : "🔊"}
              </button>
            </div>
          </header>

          {/* 큰 제목을 생략하는 유형은 match 뿐 — 질문이 4개라 하나만 크게 띄울 수 없다.
              ox 는 판정문이 항상 이 문제에 대한 것이라 제목을 띄운다
              (exercise.ts buildOxExercise 참고). */}
          {showTitle && (
            <h2 className="mb-[18px] break-keep text-[21px] font-bold leading-[1.45] tracking-[-0.025em] text-q-ink max-[380px]:text-[19px]">
              {q.question}
            </h2>
          )}
          {/* "코드 보고 맞히기" 지문. 보기 4개와 한 화면에 들어오게 높이 상한 + 안쪽 스크롤. */}
          {showTitle && q.quizCode && (
            <pre className="-mt-1 mb-[18px] max-h-[35dvh] overflow-auto rounded-[14px] bg-q-code px-4 py-3.5 font-mono text-sm leading-relaxed text-q-ink ring-1 ring-inset ring-q-line">
              <code>{q.quizCode}</code>
            </pre>
          )}

          {/* 오답 흔들림은 보기 묶음에만 — 제목·시트까지 흔들면 읽기 어렵다. */}
          <div ref={exerciseRef} className={shake ? "shake" : ""}>
            {renderExercise()}
          </div>
        </article>
        {/* footer 에 가려지는 걸 막는 여백.
            채점 전엔 확인 버튼 한 개뿐이라 조금만, 채점 후엔 시트가 두꺼우니 더 준다. */}
        <div className={graded ? "h-24" : "h-16"} aria-hidden />
      </div>

      {/* ── 하단 고정 footer ──
          채점 전 = "확인" 버튼 한 개.
          채점 후 = 피드백 시트(흰 바탕 + 위쪽 초록/빨강 띠 + 해설 + 다음).
          -mx-4 px-4 로 좌우 여백을 뚫고 나가 화면 폭을 꽉 채운다
          (부모 main 이 px-4 를 주고 있어서, 그만큼 음수 마진으로 되돌리는 흔한 기법). */}
      {/* 시트가 화면을 다 먹지 않도록 전체 높이에 상한을 건다.
          dvh = "지금 실제로 보이는 화면 높이" (모바일 주소창이 접혔다 펴져도 정확).

          왜 45dvh 인가: 해설이 평균 217자라 시트는 상한이 얼마든 늘 꽉 찬다.
          55dvh 였을 때 640px 폰에서 본문에 102px 만 남아, 방금 고른 오답과 정답
          보기가 화면 밖으로 밀려났다 — 채점 직후에 가장 보고 싶은 두 가지다.
          10%p 를 본문에 돌려주면 보기 4개가 들어온다. 해설은 어차피 넘쳐서
          자체 스크롤되므로, 줄어드는 건 "한 번에 보이는 해설 줄 수"뿐이다.
          오답은 해설이 핵심이라 50dvh + Q.줄 생략. */}
      <div
        className={
          (!graded && exercise.type === "ox" ? "hidden sm:flex " : "") +
          (graded && !isCorrect ? "max-h-[50dvh] " : "max-h-[45dvh] ") +
          "-mx-4 flex shrink-0 flex-col px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] " +
          (!graded
            ? // 채점 전엔 바탕 없이 버튼만 — 카드 아래에 검정 버튼 하나가 놓인 느낌.
              "pt-3"
            : // 시트는 흰 바탕 + 둥근 위 모서리. 정답/오답은 제목 색(초록/빨강)으로 구분한다.
              "feedback-rise rounded-t-[24px] bg-white pt-5 shadow-sheet")
        }
      >
        {!graded ? (
          isTwoStep ? (
            <>
              <button
                onClick={handleCheck}
                disabled={selected === null}
                className={
                  "w-full " +
                  // 비활성은 opacity 트릭이 아니라 진짜 회색으로 갈아끼운다.
                  // (opacity 로 흐리게 하면 배경이 비쳐서 "고장난 버튼"처럼 보인다.)
                  (selected === null ? BTN_PRIMARY_OFF : BTN_PRIMARY)
                }
              >
                확인
              </button>
              {/* 키보드 힌트 — 물리 키보드가 있을 때만 의미가 있어서 sm 이상에서만. */}
              <p className="mt-1.5 hidden text-center text-xs font-medium text-q-muted sm:block">
                {KEY_HINT_BY_TYPE[exercise.type]}
              </p>
            </>
          ) : (
            // ox/typing/speak/match 는 본문 안에서 바로 채점된다.
            // 빈 안내문 대신 이 유형에서 실제로 도움이 되는 한 줄을 보여준다.
            // (ox 의 "O / X 키" 안내는 키보드가 있는 sm 이상에서만)
            <p
              className={
                "py-2 text-center text-[13px] font-medium text-q-muted " +
                (exercise.type === "ox" ? "hidden sm:block" : "")
              }
            >
              {SUBMIT_HINT_BY_TYPE[exercise.type] ?? KEY_HINT_BY_TYPE[exercise.type]}
            </p>
          )
        ) : (
          <div className="mx-auto flex min-h-0 w-full max-w-xl flex-col gap-3">
            {/* ① 제목 줄 — 정답: 버디 아트 + "정답이에요" + 한마디 / 오답: "아쉬워요" + 정답 알려주기 */}
            <div className="flex shrink-0 items-start gap-3">
              {isCorrect && buddyArt && (
                <pre
                  aria-hidden
                  className="max-w-[64px] shrink-0 overflow-hidden text-center font-mono text-xs leading-tight text-q-ink"
                >
                  {buddyArt}
                </pre>
              )}
              <div className="min-w-0 flex-1">
                {/* aria-live: 스크린리더가 "정답/오답"을 소리로 알려준다.
                    XP 는 xpFor() 한 곳에서만 만든다 — "몰랐어요"를 켜면 즉시 +7 로 바뀐다. */}
                <p
                  aria-live="polite"
                  className={
                    "flex flex-wrap items-center gap-x-2 gap-y-1 text-lg font-extrabold tracking-[-0.02em] " +
                    (isCorrect ? "text-q-ok" : exercise.type === "speak" ? "text-q-ink" : "text-q-ng")
                  }
                >
                  {isCorrect ? "정답이에요" : exercise.type === "speak" ? "한 번 더 보면 돼요" : "아쉬워요"}
                  <span className="ml-auto flex items-center gap-1.5">
                    <span
                      className={
                        "rounded-lg px-2 py-1 text-[13px] font-bold tabular-nums " +
                        // 오답 XP 는 "흐리게" — 투명도 대신 회색 칩으로(글자 대비 유지).
                        (isCorrect ? "bg-q-ok-bg text-q-ok" : "bg-q-btn text-q-ink2")
                      }
                    >
                      +{xpFor(isCorrect, unsure)} XP
                    </span>
                    {isCorrect && combo >= 2 && (
                      <span className="rounded-lg bg-q-btn px-2 py-1 text-[13px] font-bold tabular-nums text-q-ink2">
                        🔥 {combo}연속
                      </span>
                    )}
                  </span>
                </p>
                {isCorrect
                  ? buddyArt && (
                      <p className="mt-0.5 text-sm font-medium text-q-muted">
                        “{pickLine(CHEER_RIGHT, q.id + "o")}”
                      </p>
                    )
                  : exercise.type === "match"
                  ? <p className="mt-0.5 text-[15px] font-medium text-q-ink2">중간에 실수가 있었어요 — 해설로 확인해요</p>
                  : exercise.type === "code"
                  ? <p className="mt-0.5 break-keep text-[15px] font-medium text-q-ink2">초록 칸이 정답이에요 — 칸을 누르면 주석까지 볼 수 있어요</p>
                  : exercise.type === "fill"
                  ? <p className="mt-0.5 break-keep text-[15px] font-medium text-q-ink2">정답은 「{exercise.answers.join(" · ")}」이에요</p>
                  : exercise.type === "order"
                  ? <p className="mt-0.5 break-keep text-[15px] font-medium text-q-ink2">빨간 줄의 자리가 틀렸어요 — 정답 순서를 확인해요</p>
                  : correctShort && (
                      <p className="mt-0.5 line-clamp-2 break-keep text-[15px] font-medium text-q-ink2">
                        정답은 「{correctShort}」이에요
                      </p>
                    )}
              </div>
            </div>

            {/* 채점 직후 본문이 짧아져 지문이 잘려 보이던 문제 —
                지문을 시트 안으로 데려왔다. (match 는 질문이 4개라 제외) */}
            {isCorrect && exercise.type !== "match" && (
              <p className="line-clamp-2 shrink-0 break-keep text-[13px] font-medium leading-snug text-q-muted">
                Q. {q.question}
              </p>
            )}

            {/* 해설 — 시트에 남는 공간만 쓰고, 넘치면 여기 안에서만 스크롤한다.
                (flex-1 min-h-0 → 시트 전체 상한 45dvh 안에 알아서 들어간다) */}
            <div className="min-h-0 flex-1 overflow-y-auto break-keep rounded-[14px] bg-q-btn p-4 text-[15px] leading-[1.7] text-q-ink2">
              {q.answer}
              {q.code && (
                <pre className="mt-3 overflow-x-auto rounded-xl bg-white px-4 py-3 font-mono text-[13px] leading-relaxed text-q-ink ring-1 ring-inset ring-q-line">
                  <code>{q.code}</code>
                </pre>
              )}
            </div>

            {/* ② 메타 줄 — SRS 와 연결: 다음 복습이 언제인지 / 복습 목록에 들어갔는지.
                "사실 몰랐어요" 는 맞혔을 때만 — 누르면 understood 대신 fuzzy 로 기록돼
                복습 큐에 계속 남는다. (틀렸으면 이미 '모름'으로 기록되니 의미가 없다) */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-q-muted">
                {!isCorrect
                  ? "🔁 복습 목록에 넣었어요"
                  : unsure
                  ? "📅 복습 큐에 남겨둘게요"
                  : `📅 다음 복습 ${nextReviewDays}일 뒤`}
              </p>
              {isCorrect && (
                <button
                  onClick={toggleUnsure}
                  aria-pressed={unsure}
                  className={
                    "q-press min-h-11 rounded-xl px-3 text-[13px] font-bold " +
                    (unsure ? "bg-q-ink text-white" : "bg-q-btn text-q-ink2 hover:bg-q-hover")
                  }
                >
                  {unsure ? "✓ 사실 몰랐어요" : "🤔 사실 몰랐어요"}
                </button>
              )}
            </div>

            {/* ③ 다음 — 정답/오답 상관없이 검정 Primary (빨간 CTA 는 "또 틀렸다"는 느낌이라 금지). */}
            <button onClick={handleContinue} className={BTN_PRIMARY + " w-full shrink-0"}>
              {goesToResult ? "결과 보기" : mode === "lesson" && isLastQuestion ? "다시 도전" : "다음 문제"}
            </button>
          </div>
        )}
      </div>

      {/* XP 플로트 — "+12" 가 위로 떠오르며 사라진다 (게임에서 데미지 숫자 뜨는 그것).
          노랑은 흰 배경에서 너무 흐려 보여서 주황 글자색(fox-ink)을 썼다. */}
      {floatText && (
        <div className="pointer-events-none absolute left-1/2 top-1/3 z-10 -translate-x-1/2">
          <div className="float-up font-round text-3xl font-extrabold text-duo-fox-ink">
            {floatText}
          </div>
        </div>
      )}
    </div>
  );
}
