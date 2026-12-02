"""Bounded CPython-AST registration constants; never execute target code.

This implementation does not import the Tree-sitter frontend or its resolver.
"""
import ast
import re
import sys

# PEP 758 (Python 3.14): `except A, B:` — parentheses-free, only WITHOUT `as` — means exactly
# `except (A, B):`. A host older than 3.14 cannot parse it, so the result used to depend on
# which Python ran SPARDA (the FastAPI template's deps.py: 0 guards on 3.12). One bounded,
# meaning-preserving retry; the rewrite keeps every line number.
PEP758 = re.compile(
    r"^(?P<head>[ \t]*except\*?[ \t]+)"
    r"(?P<types>[A-Za-z_][\w.]*(?:[ \t]*,[ \t]*[A-Za-z_][\w.]*)+)[ \t]*:",
    re.M)
HOST_PYTHON = "%d.%d" % sys.version_info[:2]


def parse_python(src, filename="<unknown>"):
    """ast.parse with the host interpreter, then one PEP 758 retry on a SyntaxError.

    Returns (tree, normalized). Raises the ORIGINAL SyntaxError when the retry does not
    apply or still fails — a file this cannot read stays unread, never guessed."""
    try:
        return ast.parse(src, filename=filename), False
    except SyntaxError as original:
        rewritten, count = PEP758.subn(
            lambda m: m.group("head") + "(" + m.group("types") + "):", src)
        if not count:
            raise
        try:
            return ast.parse(rewritten, filename=filename), True
        except SyntaxError:
            raise original


def registration_path(tree, expression):
    if isinstance(expression, ast.Constant) and isinstance(expression.value, str):
        return expression.value
    receiver = expression.value if isinstance(expression, ast.Subscript) else expression
    if not isinstance(receiver, ast.Name):
        return None
    definitions = [n for n in tree.body if isinstance(n, ast.Assign)
                   and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name)
                   and n.targets[0].id == receiver.id]
    if len(definitions) != 1:
        return None
    definition = definitions[0]
    if (definition.lineno, definition.col_offset) >= (expression.lineno, expression.col_offset):
        return None
    permitted = {id(definition.targets[0])}
    for function in tree.body:
        if not isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for decorator in function.decorator_list:
            if not isinstance(decorator, ast.Call):
                continue
            argument = decorator.args[0] if decorator.args else next(
                (kw.value for kw in decorator.keywords if kw.arg == "path"), None)
            if isinstance(argument, ast.Name) and isinstance(definition.value, ast.Constant) and isinstance(definition.value.value, str):
                permitted.add(id(argument))
            elif isinstance(argument, ast.Subscript) and isinstance(argument.value, ast.Name) and isinstance(argument.slice, ast.Constant) and isinstance(argument.slice.value, str):
                permitted.add(id(argument.value))
    for count, node in enumerate(ast.walk(tree)):
        if count >= 50000:
            return None
        if isinstance(node, ast.ImportFrom) and any(n.name == "*" for n in node.names):
            return None
        if isinstance(node, ast.Name):
            if node.id in ("exec", "eval", "globals", "locals", "__import__"):
                return None
            if node.id == receiver.id and id(node) not in permitted:
                return None
    if isinstance(expression, ast.Name):
        value = definition.value
        return value.value if isinstance(value, ast.Constant) and isinstance(value.value, str) else None
    if not isinstance(expression.slice, ast.Constant) or not isinstance(expression.slice.value, str):
        return None
    dictionary = definition.value
    if not isinstance(dictionary, ast.Dict) or len(dictionary.keys) > 64:
        return None
    values = {}
    for key, value in zip(dictionary.keys, dictionary.values):
        if not isinstance(key, ast.Constant) or not isinstance(key.value, str) or not isinstance(value, ast.Constant) or not isinstance(value.value, str):
            return None
        if key.value in values:
            return None
        values[key.value] = value.value
    return values.get(expression.slice.value)


def settings_attribute(module_file, var, attr):
    """`var.attr` where `var` is a module-level settings object in `module_file`.

    Closed grammar, read without executing anything:
      class C(...):           # defined exactly once at module level
          attr: str = "lit"   # bound exactly once in the class body, to a str literal
      var = C()               # bound exactly once, a no-argument call
    and nothing else in the module stores to `attr`, defines a method named `attr`, or
    uses star imports / exec / eval / setattr. Returns (value, overridable) or None.
    `overridable` is True when C has a base class: a pydantic BaseSettings (or any
    other base) may replace the default from the environment or a parent, so the
    value is the DEFAULT, never a fact about every deployment.
    """
    try:
        with open(module_file, encoding="utf-8") as fh:
            tree, _ = parse_python(fh.read(), module_file)
    except (OSError, SyntaxError, ValueError):
        return None
    for count, node in enumerate(ast.walk(tree)):
        if count > 49999:  # same bounded budget as registration_path
            return None
        if isinstance(node, ast.ImportFrom) and "*" in [n.name for n in node.names]:
            return None
        if isinstance(node, ast.Name) and node.id in ("exec", "eval", "setattr", "globals", "locals", "__import__", "vars"):
            return None
        if isinstance(node, ast.Attribute) and node.attr == attr and isinstance(node.ctx, (ast.Store, ast.Del)):
            return None
    bindings = [n for n in tree.body if isinstance(n, ast.Assign) and len(n.targets) == 1
                and isinstance(n.targets[0], ast.Name) and n.targets[0].id == var]
    others = [n for n in ast.walk(tree) if isinstance(n, ast.Name) and n.id == var
              and isinstance(n.ctx, (ast.Store, ast.Del))]
    if len(bindings) != 1 or len(others) != 1:
        return None
    call = bindings[0].value
    if not (isinstance(call, ast.Call) and isinstance(call.func, ast.Name)
            and not call.args and not call.keywords):
        return None
    classes = [n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == call.func.id]
    if len(classes) != 1:
        return None
    cls = classes[0]
    if cls.keywords or cls.decorator_list:
        return None
    values = []
    for stmt in cls.body:
        if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)) and stmt.name == attr:
            return None
        if isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Name) and stmt.target.id == attr:
            values.append(stmt.value)
        elif isinstance(stmt, ast.Assign) and any(isinstance(t, ast.Name) and t.id == attr for t in stmt.targets):
            if len(stmt.targets) != 1:
                return None
            values.append(stmt.value)
    if len(values) != 1 or not (isinstance(values[0], ast.Constant) and isinstance(values[0].value, str)):
        return None
    return values[0].value, bool(cls.bases)
