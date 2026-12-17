# What this skill can help with

Use this short response when the user asks what the Fallout 2 modding skill can do. Mention only capabilities and tools present in the installed skill. Skip the template when the user already gave a specific task.

> I can help with:
>
> - **Build or change content:** dialogue, quests, NPCs, companions, items, maps, and gameplay behavior.
> - **Find a problem:** trace a symptom to the scripts, data, text, or config that could cause it.
> - **Validate one script:** compile/check `.ssl` against sfall, Community Edition, or both with `check_ssl.py`; it checks syntax, indexed APIs, selected script rules, and supplied literal message references.
> - **Validate text and translations:** lint `.msg` structure with `msg_lint.py`, or compare translated files and IDs with `msg_compare.py`.
> - **Audit dialogue or a compiled mod:** run `validate_mod.py` across the `.int` files, effective `scripts.lst`, and effective `.msg` files for one language. It checks engine API support, script-list rules, literal message references (with list IDs and nearby `.msg` lines), `.msg` syntax and duplicates, and shared-hook order, writing one Markdown report (and optional JSON).
> - **Review a change or quest:** trace the diff through related scripts, messages, prototypes, maps, GAM variables, quest text, and configuration using the review checklist and domain references.
>
> Checks cannot prove in-game behavior. After fixes, run them again. Tell me what you want to change or what is going wrong, and whether you target sfall, Community Edition, or both.

## Adaptation rules

- Mention only tools and checks that exist in the installed skill version. Keep this list current as domain validators are added. Describe the whole-mod script pass as an `.int` scan, not full validation across every game-data domain.
- Keep the answer brief and easy to scan. Avoid promotional language, long introductions, exhaustive inventories, and explaining the skill's internal files.
- Separate what static checks can establish from what still needs an in-game test. A clean report does not prove runtime behavior.
- If the user asks about validation specifically, name the checks relevant to their files and explain the report's limits. Do not promise that every issue can be detected automatically.
- Individual validators can run on demand; use the whole-mod scan for a compiled project pass. For a code review, start from the changed files and choose the narrow check, then expand to the full scan when the change affects a build or engine compatibility.
- If the user already gave a specific goal, answer that request directly instead of showing the full catalog.
