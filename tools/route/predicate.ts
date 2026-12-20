// Scoped expression parser, JSON predicate converter, and three-valued evaluator.
// Never uses eval/Function and never substitutes 0 for missing locals, map vars, or globals.

import type {
  ArithOp,
  ComparisonOp,
  FactRecord,
  FactScope,
  JsonPredicate,
  PredicateExpr,
  TriValue,
  ValueExpr,
} from './schema.ts';

export type GlobalResolution =
  | { status: 'resolved'; key: string }
  | { status: 'ambiguous'; candidates: string[]; reason: string }
  | { status: 'unresolved'; reason: string };

export interface ParseContext {
  scriptId: string;
  mapId?: string;
  procedure?: string;
  resolveGlobal: (nameOrNumber: string) => GlobalResolution;
}

export type FactLookup = (key: string) => number | string | boolean | undefined;

const STAT_ENUM_NAMES = ['strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck'];
const SKILL_ENUM_NAMES = ['small_guns', 'big_guns', 'energy_weapons', 'unarmed', 'melee_weapons', 'throwing', 'first_aid', 'doctor', 'sneak', 'lockpick', 'steal', 'traps', 'science', 'repair', 'speech', 'barter', 'gambling', 'outdoorsman'];

export function normalizeStatIdentifier(value: string): string {
  return normalizeEnumArgument(value, 'stat', STAT_ENUM_NAMES);
}

export function normalizeSkillIdentifier(value: string): string {
  return normalizeEnumArgument(value, 'skill', SKILL_ENUM_NAMES);
}

function normalizeEnumArgument(value: string, prefix: string, names: string[]): string {
  const trimmed = value.trim().toLowerCase().replace(new RegExp(`^${prefix}_`), '');
  if (/^\d+$/.test(trimmed)) return names[Number(trimmed)] ?? trimmed;
  return trimmed;
}

export function factLookupFromMap(facts: Record<string, FactRecord>): FactLookup {
  return (key: string) => {
    const rec = facts[key];
    if (!rec || !rec.known || rec.validity === 'retired' || rec.validity === 'stale') return undefined;
    return rec.value;
  };
}

export function inferScope(key: string): FactScope {
  const prefix = key.slice(0, key.indexOf(':'));
  const scopes: FactScope[] = [
    'global', 'map', 'local', 'script', 'frame', 'stat', 'perk', 'skill', 'trait', 'item', 'caps', 'location', 'ending',
  ];
  return scopes.includes(prefix as FactScope) ? (prefix as FactScope) : 'custom';
}

export function fromJsonPredicate(json: JsonPredicate): PredicateExpr {
  if ('all' in json) return { kind: 'all', items: json.all.map(fromJsonPredicate) };
  if ('any' in json) return { kind: 'any', items: json.any.map(fromJsonPredicate) };
  if ('not' in json) return { kind: 'not', item: fromJsonPredicate(json.not) };
  for (const op of ['eq', 'neq', 'gt', 'gte', 'lt', 'lte'] as const) {
    if (op in json) {
      const [key, val] = (json as Record<typeof op, [string, number | string | boolean]>)[op];
      return {
        kind: 'cmp',
        op,
        left: { kind: 'fact', key, scope: inferScope(key) },
        right: { kind: 'literal', value: val },
      };
    }
  }
  return { kind: 'opaque', raw: JSON.stringify(json), reason: 'unsupported JSON predicate' };
}

export function parseComparisonPredicate(factKey: string, raw: string): PredicateExpr {
  const trimmed = raw.trim();
  const match = /^(>=|<=|==|!=|>|<)\s*(-?\d+(?:\.\d+)?)$/.exec(trimmed);
  if (match) {
    const opMap: Record<string, ComparisonOp> = {
      '==': 'eq',
      '!=': 'neq',
      '>': 'gt',
      '>=': 'gte',
      '<': 'lt',
      '<=': 'lte',
    };
    return {
      kind: 'cmp',
      op: opMap[match[1]],
      left: { kind: 'fact', key: factKey, scope: inferScope(factKey) },
      right: { kind: 'literal', value: Number(match[2]) },
    };
  }
  const bare = /^-?\d+(?:\.\d+)?$/.exec(trimmed);
  if (bare) {
    return {
      kind: 'cmp',
      op: 'eq',
      left: { kind: 'fact', key: factKey, scope: inferScope(factKey) },
      right: { kind: 'literal', value: Number(trimmed) },
    };
  }
  return { kind: 'opaque', raw, reason: `unparsed comparison "${raw}"` };
}

export function iqGuardPredicate(bound: number, actor = 'dude'): PredicateExpr {
  return { kind: 'iq_guard', bound, actor, raw: `giq_option(${bound})` };
}

// ---------- Tokenizer ----------

type TokenKind = 'num' | 'str' | 'ident' | 'op' | 'punct' | 'eof';
interface Token {
  kind: TokenKind;
  text: string;
  pos: number;
}

const KEYWORDS = new Set(['and', 'or', 'not', 'bwand', 'bwor', 'bwxor', 'bwnot', 'floor']);

function tokenize(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '…' || ch === '?') return null;
    if (ch === '"') {
      const start = i++;
      let val = '';
      while (i < input.length && input[i] !== '"') {
        if (input[i] === '\\' && i + 1 < input.length) {
          val += input[i + 1];
          i += 2;
        } else {
          val += input[i++];
        }
      }
      if (i >= input.length) return null;
      i++;
      tokens.push({ kind: 'str', text: val, pos: start });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < input.length && /[0-9.]/.test(input[i])) i++;
      tokens.push({ kind: 'num', text: input.slice(start, i), pos: start });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < input.length && /[A-Za-z0-9_]/.test(input[i])) i++;
      const word = input.slice(start, i);
      tokens.push({ kind: KEYWORDS.has(word) ? 'op' : 'ident', text: word, pos: start });
      continue;
    }
    const two = input.slice(i, i + 2);
    if (two === '==' || two === '!=' || two === '<=' || two === '>=') {
      tokens.push({ kind: 'op', text: two, pos: i });
      i += 2;
      continue;
    }
    if ('<>+-*/%'.includes(ch)) {
      tokens.push({ kind: 'op', text: ch, pos: i });
      i++;
      continue;
    }
    if ('()[],'.includes(ch)) {
      tokens.push({ kind: 'punct', text: ch, pos: i });
      i++;
      continue;
    }
    return null;
  }
  tokens.push({ kind: 'eof', text: '', pos: i });
  return tokens;
}

// ---------- Parser ----------

class ConditionParser {
  private readonly tokens: Token[];
  private pos = 0;
  private readonly raw: string;
  private readonly ctx: ParseContext;

  constructor(tokens: Token[], raw: string, ctx: ParseContext) {
    this.tokens = tokens;
    this.raw = raw;
    this.ctx = ctx;
  }

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private next(): Token {
    return this.tokens[this.pos++];
  }

  private match(kind: TokenKind, text?: string): boolean {
    const t = this.peek();
    if (t.kind === kind && (text === undefined || t.text === text)) {
      this.pos++;
      return true;
    }
    return false;
  }

  parsePredicate(): PredicateExpr {
    const expr = this.parseOr();
    if (this.peek().kind !== 'eof') {
      return { kind: 'opaque', raw: this.raw, reason: `unexpected trailing token "${this.peek().text}"` };
    }
    return expr;
  }

  private parseOr(): PredicateExpr {
    const items: PredicateExpr[] = [this.parseAnd()];
    while (this.match('op', 'or')) {
      items.push(this.parseAnd());
    }
    return items.length === 1 ? items[0] : { kind: 'any', items };
  }

  private parseAnd(): PredicateExpr {
    const items: PredicateExpr[] = [this.parseNot()];
    while (this.match('op', 'and')) {
      items.push(this.parseNot());
    }
    return items.length === 1 ? items[0] : { kind: 'all', items };
  }

  private parseNot(): PredicateExpr {
    if (this.match('op', 'not')) {
      return { kind: 'not', item: this.parseNot() };
    }
    // Check if parenthesized sub-expression is a boolean predicate or a value expression.
    if (this.peek().kind === 'punct' && this.peek().text === '(') {
      const saved = this.pos;
      this.next();
      const inner = this.parseOr();
      if (this.match('punct', ')') && !this.isComparisonOrArithNext()) {
        return inner;
      }
      this.pos = saved;
    }
    return this.parseComparison();
  }

  private isComparisonOrArithNext(): boolean {
    const t = this.peek();
    return (
      t.kind === 'op' &&
      ['==', '!=', '<=', '>=', '<', '>', '+', '-', '*', '/', '%', 'bwand', 'bwor', 'bwxor'].includes(t.text)
    );
  }

  private parseComparison(): PredicateExpr {
    const left = this.parseBitwiseOr();
    const t = this.peek();
    const opMap: Record<string, ComparisonOp> = {
      '==': 'eq',
      '!=': 'neq',
      '<': 'lt',
      '<=': 'lte',
      '>': 'gt',
      '>=': 'gte',
    };
    if (t.kind === 'op' && t.text in opMap) {
      this.next();
      const right = this.parseBitwiseOr();
      return { kind: 'cmp', op: opMap[t.text], left, right };
    }
    if (left.kind === 'opaque') {
      return { kind: 'opaque', raw: left.raw, reason: left.reason, candidates: left.candidates };
    }
    return { kind: 'truthy', expr: left };
  }

  private parseBitwiseOr(): ValueExpr {
    let left = this.parseBitwiseXor();
    while (this.match('op', 'bwor')) {
      left = { kind: 'arith', op: 'bwor', left, right: this.parseBitwiseXor() };
    }
    return left;
  }

  private parseBitwiseXor(): ValueExpr {
    let left = this.parseBitwiseAnd();
    while (this.match('op', 'bwxor')) {
      left = { kind: 'arith', op: 'bwxor', left, right: this.parseBitwiseAnd() };
    }
    return left;
  }

  private parseBitwiseAnd(): ValueExpr {
    let left = this.parseAdditive();
    while (this.match('op', 'bwand')) {
      left = { kind: 'arith', op: 'bwand', left, right: this.parseAdditive() };
    }
    return left;
  }

  private parseAdditive(): ValueExpr {
    let left = this.parseMultiplicative();
    while (this.peek().kind === 'op' && (this.peek().text === '+' || this.peek().text === '-')) {
      const op: ArithOp = this.next().text === '+' ? 'add' : 'sub';
      left = { kind: 'arith', op, left, right: this.parseMultiplicative() };
    }
    return left;
  }

  private parseMultiplicative(): ValueExpr {
    let left = this.parseUnary();
    while (this.peek().kind === 'op' && (this.peek().text === '*' || this.peek().text === '/' || this.peek().text === '%')) {
      const sym = this.next().text;
      const op: ArithOp = sym === '*' ? 'mul' : sym === '/' ? 'div' : 'mod';
      left = { kind: 'arith', op, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): ValueExpr {
    if (this.match('op', '-')) {
      const inner = this.parseUnary();
      if (inner.kind === 'literal' && typeof inner.value === 'number') {
        return { kind: 'literal', value: -inner.value };
      }
      return { kind: 'unary', op: 'neg', operand: inner };
    }
    if (this.match('op', 'bwnot')) return { kind: 'unary', op: 'bwnot', operand: this.parseUnary() };
    if (this.match('op', 'floor')) return { kind: 'unary', op: 'floor', operand: this.parseUnary() };
    return this.parsePrimary();
  }

  private parsePrimary(): ValueExpr {
    const t = this.peek();
    if (t.kind === 'num') {
      this.next();
      return { kind: 'literal', value: Number(t.text) };
    }
    if (t.kind === 'str') {
      this.next();
      return { kind: 'literal', value: t.text };
    }
    if (this.match('punct', '(')) {
      const inner = this.parseBitwiseOr();
      if (!this.match('punct', ')')) {
        return { kind: 'opaque', raw: this.raw, reason: 'unclosed parenthesis' };
      }
      return inner;
    }
    if (t.kind === 'ident') {
      this.next();
      const name = t.text;
      // Indexed access: script_variable[N] or local[N]
      if (this.match('punct', '[')) {
        const idx = this.parseBitwiseOr();
        if (!this.match('punct', ']')) {
          return { kind: 'opaque', raw: this.raw, reason: `unclosed bracket after ${name}` };
        }
        if (idx.kind === 'literal' && typeof idx.value === 'number') {
          if (name === 'script_variable') {
            return {
              kind: 'fact',
              key: `script:${this.ctx.scriptId}:${idx.value}`,
              scope: 'script',
              raw: `script_variable[${idx.value}]`,
            };
          }
          if (name === 'local') {
            const proc = this.ctx.procedure ?? 'unknown_proc';
            return {
              kind: 'fact',
              key: `frame:${this.ctx.scriptId}:${proc}:${idx.value}`,
              scope: 'frame',
              raw: `local[${idx.value}]`,
            };
          }
        }
        return { kind: 'opaque', raw: `${name}[...]`, reason: `dynamic index on ${name}` };
      }
      // Function call: global_var(...), local_var(...), map_var(...), get_critter_stat(...), etc.
      if (this.match('punct', '(')) {
        const args: string[] = [];
        if (!this.match('punct', ')')) {
          while (true) {
            args.push(this.consumeArgText());
            if (this.match('punct', ')')) break;
            if (!this.match('punct', ',')) {
              return { kind: 'opaque', raw: this.raw, reason: `malformed arguments in ${name}(...)` };
            }
          }
        }
        return this.resolveCall(name, args);
      }
      if (name === 'true') return { kind: 'literal', value: true };
      if (name === 'false') return { kind: 'literal', value: false };
      return { kind: 'opaque', raw: name, reason: `unresolved symbol "${name}"` };
    }
    return { kind: 'opaque', raw: this.raw, reason: `unexpected token "${t.text || 'EOF'}"` };
  }

  private consumeArgText(): string {
    let depth = 0;
    const parts: string[] = [];
    while (this.peek().kind !== 'eof') {
      const t = this.peek();
      if (depth === 0 && (t.text === ',' || t.text === ')')) break;
      if (t.text === '(' || t.text === '[') depth++;
      if (t.text === ')' || t.text === ']') depth--;
      parts.push(this.next().text);
    }
    return parts.join(' ').trim();
  }

  private resolveCall(name: string, args: string[]): ValueExpr {
    const rawCall = `${name}(${args.join(', ')})`;
    if (name === 'global_var' && args.length === 1) {
      const res = this.ctx.resolveGlobal(args[0]);
      if (res.status === 'resolved') {
        return { kind: 'fact', key: res.key, scope: 'global', raw: rawCall };
      }
      if (res.status === 'ambiguous') {
        return { kind: 'opaque', raw: rawCall, reason: res.reason, candidates: res.candidates };
      }
      return { kind: 'opaque', raw: rawCall, reason: res.reason };
    }
    if (name === 'local_var' && args.length === 1 && /^\d+$/.test(args[0])) {
      return {
        kind: 'fact',
        key: `local:${this.ctx.scriptId}:${args[0]}`,
        scope: 'local',
        raw: rawCall,
      };
    }
    if (name === 'map_var' && args.length === 1 && /^\d+$/.test(args[0])) {
      const mapScope = this.ctx.mapId ?? `unscoped(${this.ctx.scriptId})`;
      return {
        kind: 'fact',
        key: `map:${mapScope}:${args[0]}`,
        scope: 'map',
        raw: rawCall,
      };
    }
    if (name === 'get_critter_stat' && args.length === 2) {
      const actor = args[0] === 'dude_obj' ? 'dude' : args[0];
      const statName = normalizeStatIdentifier(args[1]);
      return {
        kind: 'fact',
        key: `stat:${actor}:${statName}`,
        scope: 'stat',
        raw: rawCall,
      };
    }
    if (name === 'has_skill' && args.length === 2) {
      const actor = args[0] === 'dude_obj' ? 'dude' : args[0];
      const skillName = normalizeSkillIdentifier(args[1]);
      return {
        kind: 'fact',
        key: `skill:${actor}:${skillName}`,
        scope: 'skill',
        raw: rawCall,
      };
    }
    if ((name === 'has_perk' || name === 'perk_level') && args.length === 1) {
      return {
        kind: 'fact',
        key: `perk:dude:${args[0].toLowerCase()}`,
        scope: 'perk',
        raw: rawCall,
      };
    }
    if (name === 'has_trait' && args.length === 3) {
      const actor = args[1] === 'dude_obj' ? 'dude' : args[1];
      return {
        kind: 'fact',
        key: `trait:${actor}:${args[0]}:${args[2]}`,
        scope: 'trait',
        raw: rawCall,
      };
    }
    if (name === 'obj_is_carrying_obj_pid' && args.length === 2 && /^\d+$/.test(args[1])) {
      const actor = args[0] === 'dude_obj' ? 'dude' : args[0];
      return {
        kind: 'fact',
        key: `item:${actor}:${args[1]}`,
        scope: 'item',
        raw: rawCall,
      };
    }
    return { kind: 'opaque', raw: rawCall, reason: `unsupported engine expression "${name}"` };
  }
}

export function parseCondition(raw: string, ctx: ParseContext): PredicateExpr {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'opaque', raw, reason: 'empty condition' };
  if (trimmed.endsWith('…') || trimmed.includes('?')) {
    return { kind: 'opaque', raw: trimmed, reason: 'truncated or unknown operand in scanner output' };
  }
  const tokens = tokenize(trimmed);
  if (!tokens) {
    return { kind: 'opaque', raw: trimmed, reason: 'unsupported syntax or truncated expression' };
  }
  return new ConditionParser(tokens, trimmed, ctx).parsePredicate();
}

export function parseValueExpr(raw: string, ctx: ParseContext): ValueExpr {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.endsWith('…') || trimmed.includes('?')) {
    return { kind: 'opaque', raw: trimmed, reason: 'truncated or unknown value expression' };
  }
  if (/^-?\d+$/.test(trimmed)) return { kind: 'literal', value: Number(trimmed) };
  const pred = parseCondition(trimmed, ctx);
  if (pred.kind === 'truthy') return pred.expr;
  if (pred.kind === 'opaque') {
    return { kind: 'opaque', raw: pred.raw, reason: pred.reason, candidates: pred.candidates };
  }
  return { kind: 'opaque', raw: trimmed, reason: 'non-scalar expression' };
}

export function parseWhenList(when: string[] | undefined, ctx: ParseContext, extra: PredicateExpr[] = []): PredicateExpr {
  const items: PredicateExpr[] = [...(when ?? []).map((w) => parseCondition(w, ctx)), ...extra];
  if (items.length === 0) return { kind: 'const', value: true };
  if (items.length === 1) return items[0];
  return { kind: 'all', items };
}

// ---------- Three-valued evaluator ----------

export function evaluateValue(expr: ValueExpr, lookup: FactLookup): number | string | boolean | undefined {
  switch (expr.kind) {
    case 'literal':
      return expr.value;
    case 'fact':
      return lookup(expr.key);
    case 'opaque':
      return undefined;
    case 'unary': {
      const v = evaluateValue(expr.operand, lookup);
      if (typeof v !== 'number') return undefined;
      if (expr.op === 'neg') return -v;
      if (expr.op === 'bwnot') return ~v;
      if (expr.op === 'floor') return Math.floor(v);
      return undefined;
    }
    case 'arith': {
      const l = evaluateValue(expr.left, lookup);
      const r = evaluateValue(expr.right, lookup);
      if (typeof l !== 'number' || typeof r !== 'number') return undefined;
      switch (expr.op) {
        case 'add': return l + r;
        case 'sub': return l - r;
        case 'mul': return l * r;
        case 'div': return r === 0 ? undefined : Math.trunc(l / r);
        case 'mod': return r === 0 ? undefined : l % r;
        case 'bwand': return l & r;
        case 'bwor': return l | r;
        case 'bwxor': return l ^ r;
      }
    }
  }
}

export function evaluatePredicate(expr: PredicateExpr, lookup: FactLookup): TriValue {
  switch (expr.kind) {
    case 'const':
      return expr.value ? 'true' : 'false';
    case 'opaque':
      return 'unknown';
    case 'not': {
      const inner = evaluatePredicate(expr.item, lookup);
      if (inner === 'true') return 'false';
      if (inner === 'false') return 'true';
      return 'unknown';
    }
    case 'all': {
      let hasUnknown = false;
      for (const item of expr.items) {
        const res = evaluatePredicate(item, lookup);
        if (res === 'false') return 'false'; // False decides an AND
        if (res === 'unknown') hasUnknown = true;
      }
      return hasUnknown ? 'unknown' : 'true';
    }
    case 'any': {
      let hasUnknown = false;
      for (const item of expr.items) {
        const res = evaluatePredicate(item, lookup);
        if (res === 'true') return 'true'; // True decides an OR
        if (res === 'unknown') hasUnknown = true;
      }
      return hasUnknown ? 'unknown' : 'false';
    }
    case 'truthy': {
      const v = evaluateValue(expr.expr, lookup);
      if (v === undefined) return 'unknown';
      return v ? 'true' : 'false';
    }
    case 'iq_guard': {
      const iq = lookup(`stat:${expr.actor}:intelligence`);
      const st = lookup(`perk:${expr.actor}:smooth_talker`);
      if (typeof iq !== 'number') return 'unknown';
      if (typeof st === 'number') {
        const effective = iq + st;
        return expr.bound >= 0
          ? (effective >= expr.bound ? 'true' : 'false')
          : (effective <= -expr.bound ? 'true' : 'false');
      }
      // Smooth Talker rank is always >= 0, so some bounds are still decidable.
      if (expr.bound >= 0 && iq >= expr.bound) return 'true';
      if (expr.bound < 0 && iq > -expr.bound) return 'false';
      return 'unknown';
    }
    case 'cmp': {
      const l = evaluateValue(expr.left, lookup);
      const r = evaluateValue(expr.right, lookup);
      if (l === undefined || r === undefined) return 'unknown';
      switch (expr.op) {
        case 'eq': return l === r ? 'true' : 'false';
        case 'neq': return l !== r ? 'true' : 'false';
        case 'gt': return typeof l === 'number' && typeof r === 'number' ? (l > r ? 'true' : 'false') : 'unknown';
        case 'gte': return typeof l === 'number' && typeof r === 'number' ? (l >= r ? 'true' : 'false') : 'unknown';
        case 'lt': return typeof l === 'number' && typeof r === 'number' ? (l < r ? 'true' : 'false') : 'unknown';
        case 'lte': return typeof l === 'number' && typeof r === 'number' ? (l <= r ? 'true' : 'false') : 'unknown';
      }
    }
  }
}

export function valueSatisfiesPredicate(
  factKey: string,
  candidateValue: number | string | boolean,
  predicate: PredicateExpr,
): TriValue {
  return evaluatePredicate(predicate, (k) => (k === factKey ? candidateValue : undefined));
}

export function collectUnknowns(expr: PredicateExpr, lookup: FactLookup): string[] {
  const reasons = new Set<string>();
  const walkVal = (v: ValueExpr) => {
    if (v.kind === 'fact') {
      if (lookup(v.key) === undefined) reasons.add(`unknown ${v.key}`);
    } else if (v.kind === 'opaque') {
      reasons.add(v.candidates?.length ? `${v.reason} (${v.candidates.join(', ')})` : `${v.reason}: ${v.raw}`);
    } else if (v.kind === 'arith') {
      walkVal(v.left);
      walkVal(v.right);
    } else if (v.kind === 'unary') {
      walkVal(v.operand);
    }
  };
  const walk = (p: PredicateExpr) => {
    if (evaluatePredicate(p, lookup) !== 'unknown') return;
    switch (p.kind) {
      case 'opaque':
        reasons.add(p.candidates?.length ? `${p.reason} (${p.candidates.join(', ')})` : `${p.reason}: ${p.raw}`);
        break;
      case 'not':
        walk(p.item);
        break;
      case 'all':
      case 'any':
        for (const item of p.items) walk(item);
        break;
      case 'truthy':
        walkVal(p.expr);
        break;
      case 'cmp':
        walkVal(p.left);
        walkVal(p.right);
        break;
      case 'iq_guard':
        if (lookup(`stat:${p.actor}:intelligence`) === undefined) reasons.add(`unknown stat:${p.actor}:intelligence`);
        if (lookup(`perk:${p.actor}:smooth_talker`) === undefined) reasons.add(`unknown perk:${p.actor}:smooth_talker`);
        break;
    }
  };
  walk(expr);
  return [...reasons];
}

// ---------- Formatting & Canonicalization ----------

export function formatValueExpr(v: ValueExpr): string {
  switch (v.kind) {
    case 'literal': return typeof v.value === 'string' ? JSON.stringify(v.value) : String(v.value);
    case 'fact': return v.key;
    case 'opaque': return `opaque(${v.raw})`;
    case 'unary': return `${v.op === 'neg' ? '-' : `${v.op} `}${formatValueExpr(v.operand)}`;
    case 'arith': {
      const sym: Record<ArithOp, string> = {
        add: '+', sub: '-', mul: '*', div: '/', mod: '%', bwand: 'bwand', bwor: 'bwor', bwxor: 'bwxor',
      };
      return `(${formatValueExpr(v.left)} ${sym[v.op]} ${formatValueExpr(v.right)})`;
    }
  }
}

export function formatPredicate(p: PredicateExpr): string {
  switch (p.kind) {
    case 'const': return p.value ? 'true' : 'false';
    case 'opaque': return `opaque(${p.raw} /* ${p.reason} */)`;
    case 'not': return `not(${formatPredicate(p.item)})`;
    case 'all': return `all(${p.items.map(formatPredicate).join(', ')})`;
    case 'any': return `any(${p.items.map(formatPredicate).join(', ')})`;
    case 'truthy': return formatValueExpr(p.expr);
    case 'iq_guard':
      return p.bound >= 0
        ? `iq(${p.actor})+smooth_talker >= ${p.bound}`
        : `iq(${p.actor})+smooth_talker <= ${-p.bound}`;
    case 'cmp': {
      const sym: Record<ComparisonOp, string> = {
        eq: '==', neq: '!=', gt: '>', gte: '>=', lt: '<', lte: '<=',
      };
      return `${formatValueExpr(p.left)} ${sym[p.op]} ${formatValueExpr(p.right)}`;
    }
  }
}

export function canonicalPredicateKey(p: PredicateExpr): string {
  switch (p.kind) {
    case 'const': return `const:${p.value}`;
    case 'opaque': return `opaque:${p.raw}`;
    case 'not': return `not(${canonicalPredicateKey(p.item)})`;
    case 'all': return `all(${p.items.map(canonicalPredicateKey).sort().join(',')})`;
    case 'any': return `any(${p.items.map(canonicalPredicateKey).sort().join(',')})`;
    case 'truthy': return `truthy(${formatValueExpr(p.expr)})`;
    case 'iq_guard': return `iq:${p.actor}:${p.bound}`;
    case 'cmp': return `cmp:${p.op}(${formatValueExpr(p.left)},${formatValueExpr(p.right)})`;
  }
}
