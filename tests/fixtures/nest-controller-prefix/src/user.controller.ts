import { Controller, Get } from '@nestjs/common';
import { RouteKey as Keys } from './route-key';

// the ALIASED import: the local name is `Keys`, the export is `RouteKey`
@Controller(Keys.User)
export class UserController {
  @Get(':id')
  getUser() {}
}
