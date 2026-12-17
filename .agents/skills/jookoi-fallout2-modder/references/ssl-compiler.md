# SSL compiler and diagnostics

Read the section that matches the diagnostic, flag, or optimizer behavior. For routine compilation and static checks, run the bundled checker with the intended engine.

## Compiler messages

Real text from `compile.exe`. `file:line:col` comes first. For `expecting ';'` the position is the token after the problem.

| Message | Usual cause | Fix |
|---|---|---|
| `expecting ';'.` | Missing `;`. Or a stray `;` before the reported token (after `end`, double `;;`, macro ending in `;`). Or a value-returning built-in used as a statement. Or `x++` inside an expression. Or `a mod b` | Add or remove the `;`. Assign the result to a variable |
| `Mismatched parenthesis.` | `if (a = 1)`, `&&`, `\|\|`, a missing `)` | Use `==`, `and`, `or` |
| `Expression expected.` | `!a`, `+a`, `for (;;)`, an empty call, a trailing comma in a list, built-in with too few arguments | Fix the expression |
| `Expected 'then'.` | `if (c) stmt` | Add `then` |
| `Expected 'do'.` | `while (c) begin` | Add `do` |
| `Expected begin` | `switch a + 1 begin`, `switch Proc(1) begin` | `switch (expr) begin` |
| `Expected ':'` | `case 1, 2:` or `case 1 stmt` | One value per case |
| `Premature EOF encountered.` | A `begin` without `end` | Count the blocks |
| `Expecting top-level statement` | `end;` after a procedure, a statement at file level, `variable g := expr;`, a reserved word as a procedure name | Remove it |
| `Assignment operator expected.` | `Foo(1);` for a user procedure | `call Foo(1);` |
| `Undefined symbol X.` | Variable not declared, or a macro or header missing | Declare it, include the header |
| `Undefined symbol X in factor` | Unknown name inside an expression. Often a missing header constant or a procedure called above its definition | Same |
| `Unknown name identifier X.` | Unknown name at the start of a statement. Often a project macro (`Reply`) with no header | Same |
| `Undefined procedure X.` | `call X` above a definition with no forward declaration | Add `procedure X;` at the top |
| `Redefinition of X.` / `Redefinition of procedure X.` | Same name twice. Also a parameter named like another parameter | Rename |
| `X already defined.` | A script variable and a procedure share a name | Rename |
| `Wrong number of arguments to procedure X, must be from 1 to 1.` | Argument count. Keep defaults after required parameters | Fix the call, or the default placement |
| `')' expected after args list` | Too many arguments to a built-in, or a missing comma | Check the argument list |
| `'variable' expected.` | `procedure F(a, b)` | `procedure F(variable a, variable b)` |
| `Optional arguments must not precede required arguments.` | Default value before a required parameter | Move it last |
| `Constant expected.` | A default value or a file level initializer that is not a constant | Use a constant |
| `Default argument values are not allowed for a forward-declared procedure: X` | Default on both declaration and definition | Keep the one on the declaration |
| `Division by zero!` | `/` or `%` with the constant 0 | Fix the constant |
| `Cannot use break or continue outside of loop` | `break` in a `switch` with no loop around | Use `if` and a flag |
| `switch statement with no cases` | `default` before the first `case` | Put `default` last |
| `Array variable declarations not allowed here.` | `variable a[3];` at file level | Declare it inside a procedure |
| `Initialization of array bounds with non-constant.` | `variable a[n];` | Constant size, or `create_array` |
| `Expected variable name symbol or 'begin' block.` | A reserved word as a variable name | Rename |
| `Error during code generation: No code for procedure X` | Forward declared and never defined. The `.int` may be left on disk anyway | Define it. Delete the `.int` |
| `Can't open include file "x.h"` | Wrong path, `-I` missing | Check the folder and `-I<dir>` |
| `Unknown #directive "text"` | A `#` comment under `-p` | Use `//` |
| More than necessary N argument(s) in macro call | Comma inside `[ ]` or `{ }` in a macro argument | Extra round brackets |
| Less than necessary N argument(s) in macro call | Too few macro arguments | Fix the call |
| `Unterminated string literal, skipped the line` | Quote not closed or a raw line break | Close it. Use `\n` |
| `Illegally formated character constant` | `'ab'` | Use a string |
| `The macro is redefined` (warning) | A `#define` for a name given with `-m` or defined twice | `#ifndef` guard |
| `Procedure X not referenced` (warning) | Nothing names the procedure. Shown only with `-O0` | See stripping |
| `Warning, no 'start' procedure` | No `start` | Add it, or ignore for a script that needs none |
| `Unrecognised escape character 'q'` (warning) | `"\q"` | Use `\\` for a backslash |

Exit code is 1 on errors. Read the exit code, not only the text, because a failed compile can leave an old or partial `.int`.

## Compile commands

```
compile.exe -q -l -p -I<headers> file.ssl -o file.int
```

Run it in the folder of the `.ssl` and give the bare file name. A path with a folder (`sub/file.ssl`) fails with `Couldn't find file file.ssl`.

| Flag | Meaning |
|---|---|
| `-q` | Do not wait for a key on error |
| `-l` | No logo |
| `-p` | Run the preprocessor. Needed for `#define` and `#include` |
| `-P` | Preprocess only. Writes `name.preprocessed.ssl` beside the source. Good for seeing macro results |
| `-I<dir>` | Add an include folder. No space. Required for sfall headers (`sfall.h`, `define_lite.h`) |
| `-o <path>` | Output path, after the source name |
| `-m<name>[=<v>]` | Predefine a macro |
| `-s` | Short-circuit for plain `and` and `or`. Do not assume it |
| `-n` | No warnings. Do not use it |
| `-b` | Old mode. `switch`, `for`, `foreach`, `break`, `continue`, `andAlso`, `div` stop being keywords |
| `-O0` `-O1` `-O2` `-O3` | Optimization. No flag is `-O1`. `-O` alone is `-O2`. `-O3` is experimental |

What each level removes (tested on procedures, read in `sslc` source for the rest):

| Level | Removes |
|---|---|
| `-O0` | Nothing. Warns for unreferenced procedures |
| `-O1` (default) | Procedures nothing reaches, and unreferenced variables. It also removes what only an already removed procedure used |
| `-O2` | Plus constant folding, constant propagation, dead code after `return` or a constant `if`, dead stores, merged variables |

A procedure survives `-O1` when its name is an engine event name (`start`, `use_p_proc`, `talk_p_proc`, and the rest of the CE list), when it is declared `export procedure X;`, when it is a timed call target (`call X in 5;`), or when a surviving procedure names it as an identifier (`call X;`, `X(1)`, `@X`, `register_hook_proc(1, X)`). It is removed when it is named only by a string, or when only a removed procedure names it. `critical` does not protect a procedure, although the sfall docs say it does. Exported variables are kept.

Constant folding changes nothing visible. Do not use `-O3`. `-O0` is for rebuilding a decompiled script.

## Traps for a Pascal or C mind

| You write | What happens | Write instead |
|---|---|---|
| `a == b` for assignment, or `a = b` in a condition | `:=` or `=` assign only as a statement. `if (a = 1)` is an error | `if (a == 1)` |
| `end;` after an `if` or `while` block | Error `expecting ';'` at the next token | `end` with no `;` |
| `if (c) then a := 1 else a := 2;` | Error. The plain statement needs its `;` | `... a := 1; else a := 2;` |
| `while (c) begin` | Missing `do` | `while (c) do begin` |
| `if (c) a := 1;` | Missing `then` | `if (c) then a := 1;` |
| `Foo(1);` for your procedure | Error | `call Foo(1);` |
| `obj_pid(x);` alone | Error `expecting ';'` | `r := obj_pid(x);` |
| `dude_obj()` | Error | `dude_obj` |
| `a && b`, `a \|\| b`, `!a`, `a <> b` | Not SSL | `and`, `or`, `not`, `!=` |
| `a or b and c` read as C | It is `(a or b) and c` | Brackets |
| `TRAIT_TRAIT` or `PCSTAT_experience` | Undefined in standard sfall/vanilla headers | Use `2` |
| `x < y < z`, `a == b == c` | Syntax error | Two comparisons joined by `and` |
| `a mod b` | Not an operator | `a % b` |
| `5 / 2` expecting 2.5 | `2`. Integer division | `5 / 2.0` |
| `floor -1.5` expecting -2 | `-1` | Round yourself |
| `"n=" + 2.5` | `n=2.50000` | `sprintf` |
| `case 1, 2:` | Error | Two cases. There is no fall through either |
| `break` in `switch` | Error, or it leaves the surrounding loop | `if` and a flag |
| `switch F(x) begin` for your procedure | `Expected begin` | `switch (F(x)) begin` |
| `variable` inside a block, expecting block scope | Visible in the whole procedure. Constant initializer set once | Assign explicitly where needed |
| `variable g := F();` at file level | Error | Assign in `start` |
| Calling a procedure above its definition | `Undefined procedure` | Forward declaration |
| Default value on declaration and definition | Error | Declaration only |
| `call "name"` and keeping the procedure | Stripped by default | `@name`, or name it in code |
| `if (obj and obj_pid(obj) == 5)` | `obj_pid(0)` still runs | `andAlso` |
| `r := a and b` as a clean boolean under `-s` | Gives the value of `b` | `andAlso` in guards only, `(a != 0) and (b != 0)` if you need 0 or 1 |
| Octal `010`, `1e3`, `0b11`, `1_000` | Ten, error, error, error | Decimal or `0x` |
| `# comment` with `-p` | Error | `//` |
| `-s` assumed | Plain `and` and `or` then do not short-circuit | Decide per project |
| A guide's `Reply(...)`, `GVAR_X` | Project macro, not in sfall | Find its definition in the mod headers |
| `compile.exe sub/x.ssl` | `Couldn't find file x.ssl` | Run in the folder |
| A failed compile | May leave a `.int` on disk | Check the exit code, delete the `.int` |
| `\v` in a string | Tab | Do not use it |
| Reading `null` | Not a name | `0` |
