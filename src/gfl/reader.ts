/** Turns source text into tokens, then into positioned S-expressions. Knows nothing about nodes. */

export type TokenType = 'LPAREN' | 'RPAREN' | 'SYMBOL' | 'KEYWORD' | 'NUMBER' | 'STRING';

export interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

export interface Position {
  line: number;
  column: number;
}

export class ParseError extends Error {
  line: number;
  column: number;
  constructor(message: string, line: number, column: number) {
    super(`${message} at line ${line}, column ${column}`);
    this.name = 'ParseError';
    this.line = line;
    this.column = column;
  }
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const MAX_DEPTH = 200;

function scan(input: string): { tokens: Token[]; end: Position } {
  const tokens: Token[] = [];
  let line = 1;
  let column = 1;
  let i = 0;

  const advance = () => {
    if (input[i] === '\n') {
      line++;
      column = 1;
    } else {
      column++;
    }
    i++;
  };

  while (i < input.length) {
    const char = input[i];
    const start = { line, column };

    if (/\s/.test(char)) {
      advance();
    } else if (char === ';') {
      // Line comment: everything up to the end of the line.
      while (i < input.length && input[i] !== '\n') advance();
    } else if (char === '(' || char === '[') {
      tokens.push({ type: 'LPAREN', value: char, ...start });
      advance();
    } else if (char === ')' || char === ']') {
      tokens.push({ type: 'RPAREN', value: char, ...start });
      advance();
    } else if (char === '"') {
      let str = '';
      advance();
      while (i < input.length && input[i] !== '"') {
        str += input[i];
        advance();
      }
      if (i >= input.length) throw new ParseError('Unterminated string literal', start.line, start.column);
      advance();
      tokens.push({ type: 'STRING', value: str, ...start });
    } else {
      let val = '';
      while (i < input.length && !/[\s()[\]";]/.test(input[i])) {
        val += input[i];
        advance();
      }
      if (val.startsWith(':')) {
        tokens.push({ type: 'KEYWORD', value: val.slice(1), ...start });
      } else {
        tokens.push({ type: NUMBER.test(val) ? 'NUMBER' : 'SYMBOL', value: val, ...start });
      }
    }
  }
  return { tokens, end: { line, column } };
}

export function tokenize(input: string): Token[] {
  return scan(input).tokens;
}

export type Atom = Position & (
  | { kind: 'number'; value: number }
  | { kind: 'symbol' | 'string' | 'keyword'; value: string }
);
export type List = Position & { kind: 'list'; open: '(' | '['; items: SExpr[] };
export type SExpr = Atom | List;

/** Reads every top-level form in the source. Throws if there are none. */
export function readForms(input: string): SExpr[] {
  const { tokens, end } = scan(input);
  if (tokens.length === 0) throw new ParseError('Empty program', end.line, end.column);
  let current = 0;

  function read(depth: number): SExpr {
    const token = tokens[current++];
    const { line, column } = token;
    switch (token.type) {
      case 'NUMBER': return { kind: 'number', value: Number(token.value), line, column };
      case 'SYMBOL': return { kind: 'symbol', value: token.value, line, column };
      case 'STRING': return { kind: 'string', value: token.value, line, column };
      case 'KEYWORD': return { kind: 'keyword', value: token.value, line, column };
      case 'RPAREN': throw new ParseError(`Unexpected '${token.value}'`, line, column);
      case 'LPAREN': break;
    }
    if (depth >= MAX_DEPTH) throw new ParseError(`Program is nested deeper than ${MAX_DEPTH} levels`, line, column);
    const open = token.value as '(' | '[';
    const close = open === '(' ? ')' : ']';
    const items: SExpr[] = [];
    while (current < tokens.length && tokens[current].type !== 'RPAREN') items.push(read(depth + 1));
    if (current >= tokens.length) throw new ParseError(`Unterminated '${open}'`, line, column);
    const closing = tokens[current++];
    if (closing.value !== close) {
      throw new ParseError(`Expected '${close}', got '${closing.value}'`, closing.line, closing.column);
    }
    return { kind: 'list', open, items, line, column };
  }

  const forms: SExpr[] = [];
  while (current < tokens.length) forms.push(read(0));
  return forms;
}
