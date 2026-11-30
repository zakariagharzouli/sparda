// Every prefix here is outside the grammar. Each controller's routes must still
// EXIST (the behaviour is real), sit without a prefix, and be DECLARED.
import { Controller, Get } from '@nestjs/common';
import { RouteKey, Hidden } from './route-key';

const ROUTES = { reports: 'reports' };
const OPTS = { path: 'spread' };
function buildPrefix(): string {
  return 'built';
}

@Controller(buildPrefix())
export class BuiltController {
  @Get('built-leaf')
  leaf() {}
}

// an object property is not frozen by the language — `ROUTES.reports = …` is legal
@Controller(ROUTES.reports)
export class ObjectMemberController {
  @Get('object-leaf')
  leaf() {}
}

// a spread could carry `path`
@Controller({ ...OPTS })
export class SpreadController {
  @Get('spread-leaf')
  leaf() {}
}

// a numeric member is not a URL segment
@Controller(RouteKey.Count)
export class NumericController {
  @Get('numeric-leaf')
  leaf() {}
}

// a member the enum does not define
@Controller(RouteKey.Missing)
export class MissingController {
  @Get('missing-leaf')
  leaf() {}
}

// an enum the other module does not export
@Controller(Hidden.Secret)
export class HiddenController {
  @Get('hidden-leaf')
  leaf() {}
}

// an options object whose `path` is a call
@Controller({ path: buildPrefix() })
export class OptionCallController {
  @Get('option-leaf')
  leaf() {}
}
