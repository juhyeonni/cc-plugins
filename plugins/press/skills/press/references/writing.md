# Writing

The reader is a teammate or a lead who has to decide, or the user who wants the result fast. They read the first screen, then the headings, then what they doubt.

Build the text as a good paper is built, and say it in everyday words. The structure makes it easy to follow; the academic tone would not.

## Structure

**Context, content, conclusion, with the conclusion moved to the front.** The page, each section and each paragraph all follow it: why this matters, what was found, what to take away. A reader can stop anywhere, so what they must know comes first.

1. **First screen:** the conclusion, and the decision if there is one. Enough to act on alone. Write it last.
2. **Body:** only the evidence the conclusion stands on. One topic is treated once, in one place.
3. **`:::details`:** raw material for someone who checks, such as a calculation or a log excerpt. Never put anything there that the decision needs.

**A finding goes claim, evidence, meaning,** like a result in a paper: the answer, the data that shows it, and what follows from it.

> **Claim (heading):** 커넥션 20개가 모두 결제사 응답을 기다렸다
> **Evidence:** 커넥션 하나를 붙잡는 시간이 12 ms에서 840 ms로 늘었습니다.
> **Meaning:** 그래서 20개뿐인 풀은 초당 약 24건밖에 처리하지 못했습니다.

**The headings alone tell the whole story.** Where the template asks for fixed names, the first sentence below each one does.

Asked for more detail, add data that supports the conclusion. Leave out how you got there, at any length: the order of the search, failed attempts, the files you opened.

## Paragraphs and sentences

| Principle | Not | But |
|---|---|---|
| One paragraph, one point, stated in its first sentence | three observations in a row | the point, then what supports it |
| From what the reader knows to what is new, the new part last | "840 ms로 늘어난 것은 커넥션 점유 시간입니다" | "커넥션 점유 시간은 840 ms로 늘었습니다" |
| One sentence, one point; over about 70 characters in Korean or Japanese, or 25 words in English, split it | "늘었고, 고갈되어, 실패했으며" | three sentences |
| The action is in the verb | "검토를 진행했습니다" | "검토했습니다" |
| Say who or what acts | "변경이 이루어졌습니다" | "v2.31이 호출 위치를 바꿨습니다" |
| One concept, one word, all the way through | 커넥션, 연결, 세션 | 커넥션 |
| No chains of nouns | "사용자의 데이터의 처리의 지연" | "사용자 데이터를 처리할 때 생기는 지연" |
| No translated phrasing: ~를 통해, ~에 대한, ~를 가지다, ~되어지다, ~적 | "분석을 통해 도출되어진" | "분석해서 얻은" |
| No phrases that fit any paper | "유의미한 시사점을 제공한다", "robust", "it is worth noting" | what it is, with its number |

Check that "this" and "그것" can only mean one thing.

**Tone.** In Korean and Japanese, headings and figure titles are in plain form (막았다, 止めた) and the body is in polite form (막았습니다, 止めました). Table cells and rows may be phrases. Never mix the two forms inside the body.

- Give a number for size and impact, and compare it with something: before, a limit, the total.
- Write about the system or the text, not about the person. No drama, and no praise without a reason.
- Explain a term that an outside teammate would not know, in a margin note.
- An action has an owner, a date and a result that can be checked. Write "owner needed" when nobody is named; never make up an owner or a date.

## Show it or say it

| The point is | Use |
|---|---|
| a size or a change | `figures`, or `bars` with one bar highlighted |
| a trend over time | `line` |
| a choice between options | `compare` with the recommended column |
| when things happened, or how long they took | `timeline` |
| what changed in code or text | a `diff` in a `figure` |
| steps in a row, or where they got stuck | `flow` |
| who calls whom, and in what order | `sequence` |
| what contains what | `tree` |
| what passed, failed or was not checked | `checks` |
| a condition that must not be missed | `callout` |
| parts that branch or connect both ways | a small SVG in a `figure` |
| who does what by when | a table |
| a cause, a reason, a judgement | prose |

One picture makes one point, and its title says that point as a sentence. It stands for the evidence, so the text around it gives the claim and the meaning and does not repeat it.

## What you know and what you think

Text without a mark is something you checked in this session: you ran it, read it or have its source. State it flatly. Mark everything else with `:estimate[...]` and give the reason in a margin note. This covers a cause you infer, a number you round from partial data and a prediction. Never mark what you checked, and never write a heading the evidence does not support. Words such as "아마" or "may" do not replace the mark.

Put a limit next to the claim it limits, and say what the reader can and cannot conclude. "Interpret with care" says nothing.

## Check

Go through the draft once per line, and fix what fails.

1. Do the first screen and the headings alone say what happened and what to do?
2. Does every finding have its claim, its evidence and its meaning, in that order?
3. Does every paragraph make one point, in its first sentence?
4. Does any sentence hold two points, or run too long? Split it.
5. Is every action a verb with someone or something doing it?
6. Does one concept ever have two names?
7. Is there a noun chain, a translated phrase or a phrase that fits any paper?
8. Is there a sentence whose removal changes nothing? Remove it.
9. Is the tone the same throughout: headings plain, body polite?
10. Is every number and name in your material, and every unverified claim marked?
11. Is a required section missing, or an empty one left in?
