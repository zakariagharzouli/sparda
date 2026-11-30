// 6 — an imported enum member. With the prefix erased this `GET :id` and
// UserController's `GET :id` were ONE entrypoint, `GET /:id`.
import { Controller, Get } from '@nestjs/common';
import { RouteKey } from './route-key';

@Controller(RouteKey.Asset)
export class AssetController {
  @Get(':id')
  getAssetInfo() {}
}
