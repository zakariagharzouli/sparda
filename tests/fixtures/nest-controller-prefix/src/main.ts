import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { AssetController } from './asset.controller';
import { UserController } from './user.controller';
import { MeController } from './me.controller';
import { AliasController } from './alias.controller';
import { TeamsController, LocalController, HostController } from './const.controller';
import {
  BuiltController,
  ObjectMemberController,
  SpreadController,
  NumericController,
  MissingController,
  HiddenController,
  OptionCallController,
} from './negative.controller';

@Module({
  controllers: [
    AssetController,
    UserController,
    MeController,
    AliasController,
    TeamsController,
    LocalController,
    HostController,
    BuiltController,
    ObjectMemberController,
    SpreadController,
    NumericController,
    MissingController,
    HiddenController,
    OptionCallController,
  ],
})
export class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
bootstrap();
