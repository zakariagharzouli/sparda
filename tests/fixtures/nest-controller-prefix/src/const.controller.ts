import { Controller, Get } from '@nestjs/common';
import { TEAMS } from './route-key';

enum Local {
  Root = 'local-root',
}

// an imported const — the grammar a method path already had
@Controller(TEAMS)
export class TeamsController {
  @Get('list')
  list() {}
}

// an options object whose `path` is a LOCAL enum member
@Controller({ path: Local.Root })
export class LocalController {
  @Get('ping')
  ping() {}
}

// an options object with no `path`: nothing moves, and nothing is in doubt
@Controller({ host: 'admin.example.com' })
export class HostController {
  @Get('host-only')
  hostOnly() {}
}
