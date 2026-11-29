import { IsBoolean, IsOptional, IsString, Length } from 'class-validator';

export class TagDto {
  @IsString() @Length(2, 64) slug!: string;
  @IsString() @Length(2, 80) name!: string;
  @IsString() @Length(4, 240) description!: string;
}

export class UpdateTagDto {
  @IsOptional() @IsString() @Length(2, 64) slug?: string;
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsString() @Length(4, 240) description?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
