import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';



export class ListCoursesQueryDto {
  @IsOptional() @IsMongoId() tag?: string;
  @IsOptional() @IsString() @MaxLength(160) q?: string;
}
