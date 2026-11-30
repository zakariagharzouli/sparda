// The options object, as Cal.com writes 37 of its 38 controllers.
import { Controller, Get, Patch } from '@nestjs/common';

@Controller({ path: '/v2/me', version: '2' })
export class MeController {
  @Get()
  read() {}

  @Patch()
  update() {}
}
