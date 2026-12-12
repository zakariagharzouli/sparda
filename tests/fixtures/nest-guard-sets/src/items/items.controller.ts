import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Role, Roles } from '../auth/roles';
import { RolesGuard } from '../auth/roles.guard';
import { ItemsService } from './items.service';

@Roles(Role.owner)
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('items')
export class ItemsController {
  constructor(private readonly items: ItemsService) {}

  @Post()
  create(@Body() body: { name: string }) {
    return this.items.create(body.name);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.items.remove(id);
  }
}
