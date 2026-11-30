import { Controller, Get, Inject, Param, Req, UseGuards } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { ItemService } from './item.service';
import { GetUser } from './get-user.decorator';

const EXTRA = { label: 'x' };

@Controller('items')
@UseGuards(AuthGuard('jwt'))
export class ItemController {
  constructor(
    @Inject(REQUEST) private readonly request: any,
    private readonly itemService: ItemService,
  ) {}

  @Get('positional-session')
  positionalSession(@Req() req: any) {
    return this.itemService.positionalSession(req.user.id);
  }
  @Get('object-session')
  objectSession(@Req() req: any) {
    return this.itemService.objectSession({ userId: req.user.id, label: 'x' });
  }
  // the identity read off the INJECTED request — Ghostfolio's whole codebase
  @Get('positional-injected')
  positionalInjected() {
    return this.itemService.positionalInjected(this.request.user.id);
  }
  @Get('object-injected')
  objectInjected() {
    return this.itemService.objectInjected({ userId: this.request.user.id, label: 'x' });
  }
  @Get('object-renamed')
  objectRenamed(@Req() req: any) {
    return this.itemService.objectRenamed({ userId: req.user.id });
  }
  @Get('positional-client/:id')
  positionalClient(@Param('id') id: string) {
    return this.itemService.positionalClient(id);
  }
  // a CLIENT value under an ownership-named key must cross as CLIENT, never as proof
  @Get('object-client/:id')
  objectClient(@Param('id') id: string) {
    return this.itemService.objectClient({ userId: id });
  }

  @Get('whole-object')
  wholeObject(@Req() req: any) {
    return this.itemService.wholeObject({ userId: req.user.id });
  }
  @Get('object-spread')
  objectSpread(@Req() req: any) {
    return this.itemService.objectSpread({ userId: req.user.id, ...EXTRA });
  }
  @Get('object-rebound')
  objectRebound(@Req() req: any) {
    return this.itemService.objectRebound({ userId: req.user.id });
  }
  @Get('object-other-key/:id')
  objectOtherKey(@Req() req: any, @Param('id') id: string) {
    return this.itemService.objectOtherKey({ actorId: req.user.id, userId: id });
  }
  @Get('custom-decorator')
  customDecorator(@GetUser() user: any) {
    return this.itemService.customDecorator(user.id);
  }
}
