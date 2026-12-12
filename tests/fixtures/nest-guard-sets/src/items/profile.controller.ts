import { Body, Controller, Patch, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ItemsService } from './items.service';

@Controller('profile')
export class ProfileController {
  constructor(private readonly items: ItemsService) {}

  @Patch()
  @UseGuards(AuthGuard('jwt'))
  update(@Body() body: { name: string }) {
    return this.items.rename(body.name);
  }
}
