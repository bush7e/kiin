import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AdminController, MasterController } from './admin/admin';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './common/auth';
import { HrmService } from './common/hrm.service';
import { PrismaModule } from './common/prisma.service';
import { DocumentsController, NewsController } from './content/content';
import { DashboardController, DashboardService } from './dashboard/dashboard';
import { GateController, GateService } from './gate/gate';
import { NotificationsController, NotificationsService } from './notifications/notifications';
import { PeopleController } from './people/people';
import { IdCardsController } from './people/id-cards';
import { RequestsController } from './requests/requests.controller';
import { RequestsService } from './requests/requests.service';
import { InvitePublicController, InvitesController, InvitesService } from './requests/invites';
import { SelfController, SelfService } from './requests/self';
import { WorkflowService } from './requests/workflow.service';
import { TrainingController, TrainingLinkController, TrainingService } from './training/training';
import { VehiclesController } from './vehicles/vehicles';

@Module({
  imports: [
    PrismaModule,
    JwtModule.register({ global: true, secret: process.env.JWT_SECRET }),
  ],
  controllers: [
    AuthController,
    RequestsController,
    GateController,
    DashboardController,
    NotificationsController,
    MasterController,
    AdminController,
    NewsController,
    DocumentsController,
    PeopleController,
    IdCardsController,
    TrainingController,
    TrainingLinkController,
    VehiclesController,
    SelfController,
    InvitesController,
    InvitePublicController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    HrmService,
    SelfService,
    InvitesService,
    NotificationsService,
    RequestsService,
    WorkflowService,
    GateService,
    DashboardService,
    TrainingService,
  ],
})
export class AppModule {}
